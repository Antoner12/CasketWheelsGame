import { opposite } from './impacts.ts';
import type { BattleStats, EffectTarget } from './battle-stats.ts';
import type { CombatRole } from './entity.ts';
import type { ActiveEffect } from './over-time.ts';

const fields = {
  STR: 'str', DEF: 'def', LCK: 'lck', ATK: 'atk', Max_HP: 'maxHp',
  HP: 'currentHp', SHLD: 'shld', BLD: 'bld', LVL: 'level',
} as const;

export interface ParameterValue {
  readonly Parameter: keyof typeof fields;
  readonly Source: 'caster' | 'target' | 'opponent';
  readonly Sign: 1 | -1;
  readonly Mode: 'fixed' | 'dynamic';
}

export type EffectValue = number | ParameterValue;

export function valueParameters(role: EffectTarget) {
  return (Object.keys(fields) as ParameterValue['Parameter'][]).filter(key =>
    role === 'player' || !['STR', 'BLD', 'LVL'].includes(key));
}

export function parseValue(value: unknown): EffectValue {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
  if (value && typeof value === 'object') {
    const { Parameter, Source, Sign, Mode } = value as ParameterValue;
    if (valueParameters('player').includes(Parameter) && (Source === 'caster' || Source === 'target' || Source === 'opponent') &&
        (Sign === 1 || Sign === -1) && (Mode === 'fixed' || Mode === 'dynamic')) {
      return Object.freeze({ Parameter, Source, Sign, Mode });
    }
  }
  throw new RangeError('Invalid SMP Value');
}

export function valueSource(source: ParameterValue['Source'], caster: CombatRole | undefined, target: EffectTarget) {
  if (source === 'target') return target;
  if (!caster) return;
  return source === 'opponent' ? opposite(caster) : caster;
}

export function supportsValue(value: EffectValue, caster: CombatRole | undefined, target: EffectTarget) {
  if (typeof value === 'number') return true;
  const source = valueSource(value.Source, caster, target);
  return !!source && valueParameters(source).includes(value.Parameter);
}

export function readValue(state: BattleStats, value: EffectValue, target: CombatRole, caster?: CombatRole) {
  if (typeof value === 'number') return value;
  const role = valueSource(value.Source, caster, target);
  const field = fields[value.Parameter];
  if (role === 'player') return state.player[field] * value.Sign || 0;
  if (role !== 'opponent' || field === 'str' || field === 'bld' || field === 'level') {
    throw new RangeError('Unavailable SMP parameter');
  }
  return state.opponent[field] * value.Sign || 0;
}

// Edges point from the parameter being read to the parameter being written.
// A new edge closes a loop iff its output can already reach its input.
export function createsCycle(active: readonly ActiveEffect[], candidate: ActiveEffect) {
  if (candidate.reference?.Mode !== 'dynamic') return false;
  const graph = new Map<string, string[]>([
    ['player.str', ['player.atk', 'player.maxHp']],
    ['player.xp', ['player.level']],
  ]);
  function input(effect: ActiveEffect) {
    const ref = effect.reference!;
    const role = valueSource(ref.Source, effect.caster, effect.target);
    return role + '.' + fields[ref.Parameter];
  }
  const output = (effect: ActiveEffect) => effect.target + '.' + effect.attribute;
  for (const effect of active) {
    if (effect.reference?.Mode !== 'dynamic') continue;
    const source = input(effect);
    if (!graph.has(source)) graph.set(source, []);
    graph.get(source)!.push(output(effect));
  }
  const source = input(candidate);
  const reachable = new Set([output(candidate)]);
  for (const key of reachable) {
    if (key === source) return true;
    for (const next of graph.get(key) ?? []) reachable.add(next);
  }
  return false;
}
