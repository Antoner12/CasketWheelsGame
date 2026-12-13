import { attributesFor, changeAttribute, clearBonuses } from './battle-stats.ts';
import type { Attribute, BattleStats, EffectTarget } from './battle-stats.ts';
import type { CombatRole } from './entity.ts';

export interface EffectDefinition {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly target: EffectTarget;
  readonly attribute: Attribute;
  readonly value: number;
  readonly frequency: 'once' | 'everyTurn';
  readonly duration: number;
  readonly infinite?: boolean;
  readonly restore?: boolean;
  readonly ignoreDef?: boolean;
}

export interface ActiveEffect extends Required<EffectDefinition> {
  readonly target: CombatRole;
  readonly remaining: number;
  readonly accumulated: number;
  readonly contribution: number;
}

export interface EffectState extends BattleStats {
  readonly activeEffects: readonly ActiveEffect[];
}

export interface EffectEvent {
  readonly kind: 'apply' | 'extend' | 'tick' | 'expire' | 'remove';
  readonly effect: ActiveEffect;
  readonly change: number;
  readonly hpChange: number;
}

export interface EffectFrame<S extends EffectState> {
  readonly state: S;
  readonly events: readonly EffectEvent[];
}

export function normalizeEffect(input: EffectDefinition): Required<EffectDefinition> {
  if (!input.id.trim() || !Number.isSafeInteger(input.value) ||
      !['once', 'everyTurn'].includes(input.frequency) ||
      !['player', 'opponent', 'both'].includes(input.target) ||
      !attributesFor(input.target).includes(input.attribute)) {
    throw new RangeError('Invalid effect ID, value or target attribute');
  }
  const infinite = input.frequency === 'everyTurn' && !!input.infinite;
  const restore = !infinite && !!input.restore;
  const duration = input.frequency === 'once' && !restore ? 1 : input.duration;
  if (!Number.isSafeInteger(duration) || duration < 1) throw new RangeError('Invalid effect duration');
  const ignoreDef = input.attribute === 'currentHp' && input.value < 0 && !!input.ignoreDef;
  return Object.freeze({ ...input, infinite, restore, duration, ignoreDef });
}

function same(effect: ActiveEffect, id: string, target: CombatRole) {
  return effect.target === target && effect.id === id;
}

function replace<S extends EffectState>(state: S, active: ActiveEffect[]): S {
  return Object.freeze({ ...state, activeEffects: Object.freeze(active) });
}

function run<S extends EffectState>(state: S, effect: ActiveEffect, kind: EffectEvent['kind']) {
  const { target, attribute, value, restore, accumulated, contribution, ignoreDef } = effect;
  const ending = kind === 'expire' || kind === 'remove';
  const instant = kind === 'apply' && effect.frequency === 'once';
  const before = state[target].currentHp;
  let change = 0;
  if (instant || kind === 'tick' || (ending && restore && contribution !== 0)) {
    const result = changeAttribute(state, target, attribute, ending ? -contribution : value, ignoreDef, ending);
    state = result.state;
    change = result.change;
    if (!ending) {
      effect = Object.freeze({
        ...effect, accumulated: accumulated + change,
        contribution: contribution + (result.contribution ?? change),
      });
    }
  }

  const active = [...state.activeEffects];
  const index = active.findIndex((e) => same(e, effect.id, target));
  if (ending) active.splice(index, 1);
  else if (index >= 0) active[index] = effect;
  else if (!instant || restore) active.push(effect);

  const event = Object.freeze({ kind, effect, change, hpChange: state[target].currentHp - before });
  return { state: replace(state, active), event };
}

/** A single source execution. Both targets get separate lifetimes and actual changes. */
export function applyEffects<S extends EffectState>(state: S, inputs: readonly EffectDefinition[]): EffectFrame<S> {
  const events: EffectEvent[] = [];
  for (const input of inputs) {
    const definition = normalizeEffect(input);
    const targets: CombatRole[] = definition.target === 'both' ? ['player', 'opponent'] : [definition.target];
    for (const target of targets) {
      const current = state.activeEffects.find((e) => same(e, definition.id, target));
      if (current?.infinite) continue;
      const effect = current
        ? { ...current, remaining: Math.min(Number.MAX_SAFE_INTEGER, current.remaining + current.duration - 1) }
        : { ...definition, target, remaining: definition.infinite ? Infinity : definition.duration, accumulated: 0, contribution: 0 };
      const result = run(state, Object.freeze(effect), current ? 'extend' : 'apply');
      events.push(result.event);
      state = result.state;
    }
  }
  return Object.freeze({ state, events: Object.freeze(events) });
}

export function removeEffect<S extends EffectState>(state: S, id: string, target: CombatRole): EffectFrame<S> | null {
  const effect = state.activeEffects.find((e) => same(e, id, target));
  if (!effect) return null;
  const result = run(state, effect, 'remove');
  return Object.freeze({ state: result.state, events: Object.freeze([result.event]) });
}

/** One accepted spin. All ticks precede expiry, including the final tick of a restoring effect. */
export function advanceEffects<S extends EffectState>(state: S, atTurnStart = state.activeEffects) {
  const frames: EffectFrame<S>[] = [];
  function step(effect: ActiveEffect, kind: 'tick' | 'expire') {
    const result = run(state, effect, kind);
    state = result.state;
    frames.push(Object.freeze({ state, events: Object.freeze([result.event]) }));
  }
  for (const effect of state.activeEffects) {
    if (effect.frequency === 'everyTurn') step(effect, 'tick');
  }
  // Applying or extending a Once modifier replaces the frozen snapshot.
  // Its countdown starts on the next spin, never on the application spin.
  const expiring: ActiveEffect[] = [];
  const active = state.activeEffects.map((effect) => {
    if (effect.infinite || (effect.frequency === 'once' && !atTurnStart.includes(effect))) return effect;
    if (effect.remaining === 1) {
      expiring.push(effect);
      return effect;
    }
    return Object.freeze({ ...effect, remaining: effect.remaining - 1 });
  });
  state = replace(state, active);
  for (const effect of expiring) step(effect, 'expire');
  return { state, frames: Object.freeze(frames) };
}

// Ending the encounter drops stat bonuses, never rewinds HP, XP or blood.
export function clearEffects<S extends EffectState>(state: S): S {
  return clearBonuses(replace(state, []));
}
