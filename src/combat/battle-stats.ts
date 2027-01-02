import { equipmentBonuses, emptyCatalog, type Inventory, type InventoryCatalog } from './inventory.ts';
import { DeferredShields } from './deferred.ts';
import { createOpponent, createPlayer, spendStatPoint, statsFromStrength, withHp, withResources } from './entity.ts';
import type { CombatEntity, CombatRole, OpponentEntity, OpponentStatEdit, PlayerEntity, PlayerStatEdit, PrimaryStat } from './entity.ts';

import { emptyImpacts, redirectDamage, spendImpact, type ImpactStacks } from './impacts.ts';
import { emptyShield, grantShield, spendShield } from './shield.ts';

const common = ['shld', 'lck', 'atk', 'def', 'currentHp'] as const;
const playerOnly = ['xp', 'bld'] as const;
export type Attribute = typeof common[number] | typeof playerOnly[number];
export type EffectTarget = CombatRole | 'both';
type Stat = Exclude<Attribute, 'shld' | 'currentHp' | 'xp' | 'bld'>;
type Bonuses = Partial<Record<Stat, number>>;

export function attributesFor(target: EffectTarget): readonly Attribute[] {
  return target === 'player' ? [...playerOnly, ...common] : common;
}

type SharedStats = Pick<CombatEntity, 'lck' | 'def' | 'atk' | 'maxHp'>;

function baseStats(player: PlayerEntity, opponent: SharedStats) {
  function shared({ lck, def, atk, maxHp }: SharedStats) {
    return { lck, def, atk, maxHp };
  }
  return Object.freeze({
    player: Object.freeze({ ...shared(player), str: player.str }),
    opponent: Object.freeze(shared(opponent)),
  });
}

export interface BattleStats {
  readonly equipment: ReturnType<typeof equipmentBonuses>;
  readonly impacts: ImpactStacks;
  readonly player: PlayerEntity;
  readonly opponent: OpponentEntity;
  readonly baseStats: ReturnType<typeof baseStats>;
  readonly bonuses: Readonly<Record<CombatRole, Readonly<Bonuses>>>;
}

const emptyBonuses = Object.freeze({ player: Object.freeze({}), opponent: Object.freeze({}) });

export function initialStats(player: PlayerEntity, opponent: OpponentEntity, shields = new DeferredShields(), catalog = emptyCatalog): BattleStats {
  const equipment = equipmentBonuses(catalog, player.inventory);
  const participants = { player, opponent };
  const grants = shields.take(player.def + equipment.def, opponent.def);
  if (player.currentHp > 0 && opponent.currentHp > 0) {
    for (const { target, amount, name } of grants) {
      if (target === 'player') participants.player = grantShield(player, amount, name);
      else participants.opponent = grantShield(opponent, amount, name);
    }
  }
  return project({
    ...participants, equipment,
    impacts: emptyImpacts, baseStats: baseStats(player, opponent), bonuses: emptyBonuses,
  }, emptyBonuses);
}

export function damageAfterDefense(damage: number, target: CombatEntity, ignoreDef = false, ignoreShld = false) {
  if (target.shld > 0 && !ignoreShld) return damage;
  return Math.max(1, damage - (ignoreDef ? 0 : target.def));
}

function clamp(n: number, min: number, max = Number.MAX_SAFE_INTEGER) {
  return Math.min(max, Math.max(min, n));
}

// Always derive from the base plus independent combat bonuses. A cap must not
// erase another effect's contribution when modifiers are removed out of order.
function project<S extends BattleStats>(state: S, bonuses: BattleStats['bonuses']): S {
  const { player, opponent } = state.baseStats;
  const str = player.str;
  function shared(role: CombatRole, atk: number, maxHp: number) {
    const base = state.baseStats[role];
    const delta = bonuses[role];
    const gear = role === 'player' ? state.equipment : undefined;
    return {
      lck: clamp(base.lck + (gear?.lck ?? 0) + (delta.lck ?? 0), Number.MIN_SAFE_INTEGER),
      def: clamp(base.def + (gear?.def ?? 0) + (delta.def ?? 0), Number.MIN_SAFE_INTEGER),
      atk: clamp(atk + (gear?.atk ?? 0) + (delta.atk ?? 0), 0),
      maxHp,
    };
  }
  const { atk, maxHp } = statsFromStrength(str);
  const hero = { ...state.player, str, ...shared('player', atk, maxHp) };
  const enemy = { ...state.opponent, ...shared('opponent', opponent.atk, opponent.maxHp) };
  return Object.freeze({
    ...state, bonuses,
    player: withHp(hero, hero.currentHp),
    opponent: withHp(enemy, enemy.currentHp),
  });
}

export function equipInventory<S extends BattleStats>(state: S, inventory: Inventory, catalog: InventoryCatalog): S {
  const player = Object.freeze({ ...state.player, inventory });
  const updated = project({ ...state, player, equipment: equipmentBonuses(catalog, inventory) }, state.bonuses);
  return Object.freeze({ ...updated, opponent: state.opponent });
}

export function clearBonuses<S extends BattleStats>(state: S): S {
  return project({
    ...state, impacts: emptyImpacts,
    player: { ...state.player, ...emptyShield }, opponent: { ...state.opponent, ...emptyShield },
  }, emptyBonuses);
}

// Spend against permanent stats, then reapply live modifiers without rebuilding shields.
export function upgradePlayer<S extends BattleStats>(state: S, stat: PrimaryStat): S | null {
  const player = spendStatPoint({ ...state.player, ...state.baseStats.player }, stat);
  if (!player) return null;
  const base = baseStats(player, state.baseStats.opponent);
  return project({ ...state, player, baseStats: base }, state.bonuses);
}

// Commit each HP change before processing the next hit, tick or reversal.
// A lethal change is a transition from living to dead, never a resurrection.
function resolveHp(impacts: ImpactStacks, role: CombatRole, previous: number, hp: number) {
  const stacks = impacts[role];
  const saved = previous > 0 && hp <= 0 && !!(stacks.debugUnkillable || stacks.Unkillable);
  if (saved && !stacks.debugUnkillable) impacts = spendImpact(impacts, role, 'Unkillable');
  return { impacts, hp: saved ? 1 : hp, saved };
}

function commitHp<S extends BattleStats>(state: S, role: CombatRole, hp: number) {
  const entity = state[role];
  const result = resolveHp(state.impacts, role, entity.currentHp, hp);
  const updated = withHp(entity, result.hp);
  return {
    state: Object.freeze({ ...state, impacts: result.impacts, [role]: updated }),
    change: updated.currentHp - entity.currentHp, saved: result.saved,
  };
}

export function editStats<S extends BattleStats>(state: S, p: PlayerStatEdit, o: OpponentStatEdit): S {
  const hero = resolveHp(state.impacts, 'player', state.player.currentHp, p.currentHp ?? state.player.currentHp);
  const enemy = resolveHp(hero.impacts, 'opponent', state.opponent.currentHp, o.currentHp ?? state.opponent.currentHp);
  const player = createPlayer({ ...state.player, ...state.baseStats.player, ...p, currentHp: hero.hp });
  const opponent = createOpponent({ ...state.opponent, ...state.baseStats.opponent, ...o, currentHp: enemy.hp });

  return project({
    ...state, impacts: enemy.impacts, baseStats: baseStats(player, opponent),
    player: { ...player, shld: state.player.shld, shieldChunks: state.player.shieldChunks, shieldSerial: state.player.shieldSerial },
    opponent: { ...opponent, shld: state.opponent.shld, shieldChunks: state.opponent.shieldChunks, shieldSerial: state.opponent.shieldSerial },
  }, state.bonuses);
}

// Resolve one hit against the snapshot left by the preceding event.
export function takeDamage<S extends BattleStats>(state: S, role: CombatRole, raw: number, ignoreDef = false, ignoreShld = false) {
  const { impacts, recipient, reflections } = redirectDamage(state.impacts, role);
  const target = state[recipient];
  const bypass = ignoreShld && !reflections;
  if (target.shld > 0 && !bypass) {
    return {
      state: Object.freeze({ ...state, impacts, [recipient]: spendShield(target, Math.max(1, raw)) }),
      change: 0, saved: false, recipient, reflections,
    };
  }
  const hp = target.currentHp - damageAfterDefense(raw, target, ignoreDef && !reflections, bypass);
  return { ...commitHp({ ...state, impacts }, recipient, hp), recipient, reflections };
}

export function changeAttribute<S extends BattleStats>(
  state: S, role: CombatRole, attribute: Exclude<Attribute, 'shld'>, value: number, ignoreDef: boolean, reverting = false, ignoreShld = false,
): { state: S; change: number; saved?: boolean; contribution?: number; recipient?: CombatRole; reflections?: number } {
  const entity = state[role];
  if (attribute === 'currentHp') {
    if (value < 0 && !reverting) return takeDamage(state, role, -value, ignoreDef, ignoreShld);
    return commitHp(state, role, entity.currentHp + value);
  }
  if (attribute === 'xp' || attribute === 'bld') {
    const { xp, bld } = state.player;
    const player = withResources(state.player, attribute === 'xp' ? xp + value : xp,
      attribute === 'bld' ? bld + value : bld);
    return { state: Object.freeze({ ...state, player }), change: player[attribute] - state.player[attribute] };
  }

  const before = entity[attribute];
  const min = attribute === 'atk' ? 0 : Number.MIN_SAFE_INTEGER;
  const delta = reverting ? value : clamp(before + value, min) - before;
  const previous = state.bonuses[role];
  const updated = Object.freeze({ ...previous, [attribute]: (previous[attribute] ?? 0) + delta });
  const next = project(state, Object.freeze({ ...state.bonuses, [role]: updated }));
  const after = next[role][attribute];
  // Another effect may have pushed the raw total below a floor. A hidden
  // contribution must still be removed when its owner expires.
  return { state: next, change: after - before, contribution: delta };
}
