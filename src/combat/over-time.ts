import { attributesFor, changeAttribute, clearBonuses, damageAfterDefense } from './battle-stats.ts';
import type { Attribute, BattleStats, EffectTarget } from './battle-stats.ts';
import type { CombatRole } from './entity.ts';

import { createsCycle, parseValue, readValue, supportsValue, type EffectValue, type ParameterValue } from './effect-value.ts';
import { advanceDetachedShields, detachShield, expireShield, grantShield, resizeShield, spendShield } from './shield.ts';

export const restackingModes = ['Duration', 'Duration+Magnitude'] as const;
export type RelativeTarget = 'self' | 'opponent' | 'both';

export function resolveTarget(caster: CombatRole, target: RelativeTarget): EffectTarget {
  if (target === 'both') return 'both';
  if (target === 'self') return caster;
  return caster === 'player' ? 'opponent' : 'player';
}

export interface EffectDefinition {
  readonly id: string;
  readonly name: string;
  readonly target: EffectTarget;
  readonly attribute: Attribute;
  readonly value: EffectValue;
  readonly caster?: CombatRole;
  readonly frequency: 'once' | 'everyUnit';
  readonly stacks: number;
  readonly unit: 'turn' | 'attack';
  readonly comboStacking: boolean;
  readonly restacking: typeof restackingModes[number];
  readonly infinite?: boolean;
  readonly restore?: boolean;
  readonly ignoreDef?: boolean;
  readonly ignoreShld?: boolean;
}

export interface ActiveEffect extends Omit<Required<EffectDefinition>, 'infinite' | 'value' | 'caster'> {
  readonly value: number;
  readonly reference?: ParameterValue;
  readonly caster?: CombatRole;
  readonly target: CombatRole;
  /** stacks includes the permanent portion, which is never spent. */
  readonly infiniteStacks: number;
  readonly accumulated: number;
  readonly contribution: number;
}

export interface EffectState extends BattleStats {
  readonly activeEffects: readonly ActiveEffect[];
}

export interface EffectEvent {
  readonly saved?: boolean;
  readonly kind: 'refresh' | 'cycle' | 'apply' | 'extend' | 'tick' | 'decay' | 'expire' | 'remove';
  readonly effect: ActiveEffect;
  readonly change: number;
  readonly shieldChange: number;
  readonly hpChange: number;
  /** Actual recipient of this change. The effect itself stays on its original target. */
  readonly recipient: CombatRole;
  readonly reflections: number;
}

export interface EffectFrame<S extends EffectState> {
  readonly state: S;
  readonly events: readonly EffectEvent[];
}

export function normalizeEffect(input: EffectDefinition) {
  const value = parseValue(input.value);
  if (!input.id.trim() || !input.name.trim() || !supportsValue(value, input.caster, input.target) ||
      (input.caster !== undefined && !['player', 'opponent'].includes(input.caster)) ||
      !['once', 'everyUnit'].includes(input.frequency) ||
      !['turn', 'attack'].includes(input.unit) || typeof input.comboStacking !== 'boolean' || !restackingModes.includes(input.restacking) ||
      !Number.isSafeInteger(input.stacks) || input.stacks < 1 ||
      !['player', 'opponent', 'both'].includes(input.target) ||
      !attributesFor(input.target).includes(input.attribute)) {
    throw new RangeError('Invalid effect definition');
  }
  const damage = input.attribute === 'currentHp' && (typeof value !== 'number' || value < 0);
  const ignoreDef = damage && !!input.ignoreDef;
  const ignoreShld = damage && !!input.ignoreShld;
  return Object.freeze({ ...input, value, infinite: !!input.infinite, restore: !!input.restore, ignoreDef, ignoreShld });
}

const limit = Number.MAX_SAFE_INTEGER;
export function magnitude(effect: Pick<ActiveEffect, 'value' | 'stacks' | 'restacking'>) {
  const count = effect.restacking === 'Duration+Magnitude' ? effect.stacks : 1;
  return Math.max(-limit, Math.min(limit, effect.value * count));
}

function same(effect: ActiveEffect, id: string, target: CombatRole) {
  return effect.target === target && effect.id === id;
}

function replace<S extends EffectState>(state: S, active: ActiveEffect[]): S {
  return Object.freeze({ ...state, activeEffects: Object.freeze(active) });
}

function run<S extends EffectState>(
  state: S, effect: ActiveEffect, kind: EffectEvent['kind'],
  { infiniteGrant, cleansing }: { infiniteGrant?: boolean; cleansing?: boolean } = {},
) {
  const { target, attribute, restore, accumulated, contribution, ignoreDef, ignoreShld, frequency } = effect;
  const ending = kind === 'expire' || kind === 'remove';
  const instant = frequency === 'once' && !restore;
  const initial = state;
  const previous = state[target];
  let recipient = target;
  let reflections = 0;
  let saved = false;
  let change = 0;
  let delta = 0;
  let reverting = false;
  if (ending && restore) {
    delta = -contribution;
    reverting = true;
  } else if (kind === 'tick' || (instant && kind === 'apply')) {
    delta = magnitude(effect);
  } else if (!ending && frequency === 'once' && restore &&
      (kind === 'apply' || effect.restacking === 'Duration+Magnitude')) {
    // Adjust only this modifier's share. Armor applies once to the total,
    // never to each stack or to the reversal of a previous adjustment.
    const raw = magnitude(effect);
    const intercept = attribute === 'currentHp' && raw < 0 && kind !== 'decay' && state.impacts[target].Reflection > 0;
    const desired = attribute === 'currentHp' && raw < 0 && !intercept
      ? -damageAfterDefense(-raw, previous, ignoreDef, ignoreShld) : raw;
    // A reflected grant carries only new raw damage, never a reversible modifier.
    delta = intercept ? (kind === 'apply' ? raw : raw - magnitude(state.activeEffects.find(e => same(e, effect.id, target))!))
      : desired - contribution;
    if (kind === 'decay') {
      // A capped change may already be smaller than the new target.
      if (Math.sign(delta) === Math.sign(raw)) delta = 0;
      reverting = true;
    }
  }

  if (attribute === 'shld') {
    let next = previous;
    const dynamic = effect.reference?.Mode === 'dynamic';
    if (cleansing) {
      next = detachShield(previous, effect.id, effect.unit, effect.infiniteStacks ? undefined : effect.stacks);
    } else if (restore && (effect.value > 0 || dynamic) && (ending || kind === 'decay')) {
      next = expireShield(previous, effect.id, ending);
    } else if (dynamic && restore && frequency === 'once' && effect.value === 0) {
      // Keep zero-capacity layers so a later rise from zero can resize them.
      const layered = effect.restacking === 'Duration+Magnitude';
      const prior = state.activeEffects.find(e => same(e, effect.id, target));
      const count = effect.stacks - (prior?.stacks ?? 0);
      if (layered || !prior) {
        next = grantShield(previous, 0, effect.name, effect.id, true, layered
          ? { size: 0, count, last: infiniteGrant ? undefined : effect.stacks - effect.infiniteStacks } : undefined);
      }
    } else if (delta < 0) {
      next = spendShield(previous, -delta);
    } else if (delta > 0) {
      const layered = restore && frequency === 'once' && effect.value > 0 && effect.restacking === 'Duration+Magnitude';
      const finite = effect.stacks - effect.infiniteStacks;
      next = grantShield(previous, delta, effect.name, effect.id, restore && effect.value > 0,
        layered ? { size: effect.value, last: infiniteGrant ? undefined : finite } : undefined);
    }
    change = next.shld - previous.shld;
    state = Object.freeze({ ...state, [target]: next });
    if (!ending) {
      // Only a new stack grants more shield. Damage never changes the nominal grant.
      const nominal = restore && frequency === 'once' && effect.value > 0;
      effect = { ...effect, accumulated: accumulated + change,
        contribution: nominal ? magnitude(effect) : contribution + change };
    }
  } else if (delta) {
    const result = changeAttribute(state, target, attribute, delta, ignoreDef || frequency === 'once' && restore, reverting, ignoreShld);
    state = result.state;
    change = result.change;
    recipient = result.recipient ?? target;
    reflections = result.reflections ?? 0;
    saved = result.saved ?? false;
    if (!ending && !reflections) {
      effect = { ...effect, accumulated: accumulated + change, contribution: contribution + (result.contribution ?? change) };
    }
  }

  Object.freeze(effect);
  const active = [...state.activeEffects];
  const index = active.findIndex((e) => same(e, effect.id, target));
  if (ending) active.splice(index, 1);
  else if (index >= 0) active[index] = effect;
  else if (!instant) active.push(effect);

  const event = Object.freeze({
    kind, effect, change, recipient, reflections, saved,
    shieldChange: state[recipient].shld - initial[recipient].shld,
    hpChange: state[recipient].currentHp - initial[recipient].currentHp,
  });
  return { state: replace(state, active), event };
}

/** A single source execution. Both targets have independent stack counts. */
export function applyEffects<S extends EffectState>(state: S, inputs: readonly EffectDefinition[], multiplier = 1): EffectFrame<S> {
  const events: EffectEvent[] = [];
  for (const input of inputs) {
    const { infinite, ...definition } = normalizeEffect(input);
    const amount = definition.stacks * (definition.comboStacking ? multiplier : 1);
    const beforeStatement = state;
    const targets: CombatRole[] = definition.target === 'both' ? ['player', 'opponent'] : [definition.target];
    for (const target of targets) {
      const current = state.activeEffects.find((e) => same(e, definition.id, target));
      const stacks = Math.min(limit, (current?.stacks ?? 0) + amount);
      const infiniteStacks = Math.min(limit, (current?.infiniteStacks ?? 0) + (infinite ? amount : 0));
      const effect: ActiveEffect = {
        ...(current ?? {
          ...definition, target, accumulated: 0, contribution: 0,
          value: readValue(beforeStatement, definition.value, target, definition.caster),
          ...(typeof definition.value !== 'number' && { reference: definition.value }),
        }), stacks, infiniteStacks,
      };
      if (!current && createsCycle(state.activeEffects, effect)) {
        events.push(Object.freeze({ kind: 'cycle', effect: Object.freeze(effect), recipient: target,
          change: 0, hpChange: 0, shieldChange: 0, reflections: 0 }));
        continue;
      }
      const result = run(state, effect, current ? 'extend' : 'apply', { infiniteGrant: infinite });
      events.push(result.event);
      state = result.state;
    }
  }
  return Object.freeze({ state: refreshDynamic(state, events), events: Object.freeze(events) });
}

export function removeEffect<S extends EffectState>(state: S, id: string, target: CombatRole): EffectFrame<S> | null {
  const effect = state.activeEffects.find((e) => same(e, id, target));
  if (!effect) return null;
  const result = run(state, effect, 'remove');
  const events: EffectEvent[] = [result.event];
  return Object.freeze({ state: refreshDynamic(result.state, events), events: Object.freeze(events) });
}

// Restore all contributions first, then refresh surviving dynamic effects once.
export function cleanseEffects<S extends EffectState>(state: S, target: CombatRole): EffectFrame<S> {
  const events: EffectEvent[] = [];
  for (const effect of state.activeEffects) {
    if (effect.target !== target) continue;
    const result = run(state, effect, 'remove', { cleansing: true });
    events.push(result.event);
    state = result.state;
  }
  return { state: refreshDynamic(state, events), events };
}

type Clock = { unit: 'attack'; attacker: CombatRole } | { unit: 'turn'; atStart: readonly ActiveEffect[] };

/** Finish all ticks before reducing modifiers or restoring expired contributions. */
export function advanceEffects<S extends EffectState>(state: S, clock: Clock) {
  const frames: EffectFrame<S>[] = [];
  function step(effect: ActiveEffect, kind: EffectEvent['kind']) {
    const result = run(state, effect, kind);
    state = result.state;
    frames.push(Object.freeze({ state, events: Object.freeze([result.event]) }));
  }
  const due = (e: ActiveEffect) => {
    if (e.unit !== clock.unit) return false;
    if (clock.unit === 'attack') return e.target === clock.attacker;
    // A freshly applied Once modifier has not affected any actions yet.
    return e.frequency === 'everyUnit' || clock.atStart.some(previous =>
      same(previous, e.id, e.target) && previous.stacks > previous.infiniteStacks);
  };
  for (const effect of state.activeEffects) {
    if (due(effect) && effect.frequency === 'everyUnit') step(effect, 'tick');
  }
  for (const effect of state.activeEffects) {
    if (!due(effect) || effect.stacks === effect.infiniteStacks) continue;
    if (effect.stacks === 1) step(effect, 'expire');
    else step({ ...effect, stacks: effect.stacks - 1 }, 'decay');
  }
  for (const role of ['player', 'opponent'] as const) {
    if (clock.unit === 'attack' && role !== clock.attacker) continue;
    const next = advanceDetachedShields(state[role], clock.unit);
    if (next !== state[role]) state = Object.freeze({ ...state, [role]: next });
  }
  const events: EffectEvent[] = [];
  const refreshed = refreshDynamic(state, events);
  if (events.length) frames.push(Object.freeze({ state: refreshed, events: Object.freeze(events) }));
  if (frames.length && refreshed !== frames.at(-1)!.state) {
    frames[frames.length - 1] = Object.freeze({ ...frames[frames.length - 1], state: refreshed });
  }
  return { state: refreshed, frames: Object.freeze(frames) };
}

export function clearEffects<S extends EffectState>(state: S): S {
  return clearBonuses(replace(state, []));
}

// One pass per group. All reads use the same snapshot, including when one
// modifier writes the input of another. No ticks, hits or casts run here.
export function refreshDynamic<S extends EffectState>(snapshot: S, events?: EffectEvent[]): S {
  let state = snapshot;
  let changed = false;
  const active = snapshot.activeEffects.map(effect => {
    const { reference, target, attribute } = effect;
    if (reference?.Mode !== 'dynamic') return effect;
    const value = readValue(snapshot, reference, target, effect.caster);
    if (value === effect.value) return effect;
    changed = true;
    const next = { ...effect, value };
    if (effect.frequency === 'once' && effect.restore) {
      const previous = state[target];
      const amount = magnitude(next);
      if (attribute === 'shld') {
        // A refresh never spends another source's shield or reissues a broken layer.
        const unit = effect.restacking === 'Duration' ? amount : value;
        const updated = resizeShield(previous, effect.id, unit);
        next.accumulated += updated.shld - previous.shld;
        next.contribution = Math.max(0, amount);
        state = Object.freeze({ ...state, [target]: updated });
      } else {
        const adjusted = (n: number) => attribute === 'currentHp' && n < 0
          ? -damageAfterDefense(-n, snapshot[target], effect.ignoreDef, effect.ignoreShld) : n;
        const desired = adjusted(amount);
        const shift = desired - adjusted(magnitude(effect));
        // A capped heal or a reflected hit may have contributed less than
        // its nominal amount. Never replay that missing part on refresh.
        const difference = desired - effect.contribution;
        const delta = shift > 0 ? Math.max(0, Math.min(shift, difference))
          : Math.min(0, Math.max(shift, difference));
        const result = changeAttribute(state, target, attribute, delta, effect.ignoreDef, attribute === 'currentHp');
        state = result.state;
        next.accumulated += result.change;
        next.contribution += result.contribution ?? result.change;
        if (result.saved) events?.push(Object.freeze({
          kind: 'refresh', effect: next, recipient: target, change: result.change,
          hpChange: result.change, shieldChange: 0, reflections: 0, saved: true,
        }));
      }
    }
    return Object.freeze(next);
  });
  return changed ? replace(state, active) : state;
}
