import { emptyInventory, type Inventory } from './inventory.ts';
import { emptyShield } from './shield.ts';
import type { ShieldChunk } from './shield.ts';

export interface CombatEntity {
  readonly shld: number;
  readonly shieldSerial: number;
  readonly shieldChunks: readonly ShieldChunk[];
  readonly id: string;
  readonly name: string;
  readonly lck: number;
  readonly atk: number;
  readonly def: number;
  readonly maxHp: number;
  readonly currentHp: number;
}

export interface PlayerEntity extends CombatEntity {
  readonly inventory: Inventory;
  readonly str: number;
  readonly xp: number;
  readonly bld: number;
  readonly level: number;
  readonly availableStatPoints: number;
  readonly spentStatPoints: number;
}

export interface OpponentEntity extends CombatEntity {
  readonly instrumentalName: string;
}

export type CombatRole = 'player' | 'opponent';
export type PrimaryStat = 'str' | 'lck' | 'def';

export interface PlayerEntityInit {
  readonly inventory?: Inventory;
  readonly id: string;
  readonly name: string;
  readonly str: number;
  readonly lck?: number;
  readonly def?: number;
  readonly currentHp?: number;
  readonly xp?: number;
  readonly bld?: number;
  readonly spentStatPoints?: number;
}

export type OpponentEntityInit =
  Pick<CombatEntity, 'id' | 'name' | 'atk' | 'maxHp'> &
  Partial<Pick<OpponentEntity, 'lck' | 'def' | 'currentHp' | 'instrumentalName'>>;

export type PlayerStatEdit = Partial<Pick<PlayerEntity, PrimaryStat | 'currentHp' | 'xp' | 'bld'>>;
export type OpponentStatEdit = Partial<Pick<CombatEntity, 'lck' | 'atk' | 'def' | 'maxHp' | 'currentHp'>>;

const HP_PER_STR = 5;
export const XP_PER_LEVEL = 10;
export const MAX_STRENGTH = Math.floor(Number.MAX_SAFE_INTEGER / HP_PER_STR);

function validateStat(name: string, value: number, min = 0, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be an integer from ${min} to ${max}`);
  }
}

export function withHp<Entity extends CombatEntity>(entity: Entity, hp: number): Entity {
  if (!Number.isFinite(hp)) {
    throw new RangeError('Current HP must be finite');
  }

  return Object.freeze({ ...entity, currentHp: Math.min(entity.maxHp, Math.max(0, hp)) });
}

export function statsFromStrength(str: number) {
  return { atk: str, maxHp: str * HP_PER_STR };
}

function progression(xp: number, spentStatPoints: number) {
  const earned = Math.floor(xp / XP_PER_LEVEL);
  return { level: earned + 1, availableStatPoints: Math.max(0, earned - spentStatPoints) };
}

// Resource changes must not rebuild derived stats over active combat modifiers.
export function withResources(player: PlayerEntity, xp: number, bld: number): PlayerEntity {
  xp = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, xp));
  bld = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, bld));
  validateStat('XP', xp);
  validateStat('BLD', bld);
  return Object.freeze({ ...player, xp, bld, ...progression(xp, player.spentStatPoints) });
}

export function createPlayer({
  id,
  name,
  str,
  lck = 0,
  def = 0,
  xp = 0,
  bld = 0,
  inventory = emptyInventory,
  spentStatPoints = 0,
  currentHp = statsFromStrength(str).maxHp,
}: PlayerEntityInit): PlayerEntity {
  validateStat('STR', str, 1, MAX_STRENGTH);
  validateStat('LCK', lck, Number.MIN_SAFE_INTEGER);
  validateStat('DEF', def);
  validateStat('XP', xp);
  validateStat('BLD', bld);
  validateStat('Spent stat points', spentStatPoints);

  return withHp({
    inventory: Object.freeze({ ...inventory }),
    ...emptyShield, id, name, str, lck, def, ...statsFromStrength(str), currentHp, xp, bld,
    ...progression(xp, spentStatPoints),
    spentStatPoints,
  }, currentHp);
}

export function createOpponent({
  id, name, instrumentalName = name, lck = 0, atk, def = 0, maxHp, currentHp = maxHp,
}: OpponentEntityInit): OpponentEntity {
  validateStat('LCK', lck, Number.MIN_SAFE_INTEGER);
  validateStat('ATK', atk);
  validateStat('DEF', def);
  validateStat('Maximum HP', maxHp, 1);

  return withHp({ ...emptyShield, id, name, instrumentalName, lck, atk, def, maxHp, currentHp }, currentHp);
}

export function spendStatPoint(player: PlayerEntity, stat: PrimaryStat): PlayerEntity | null {
  if (player.availableStatPoints === 0) return null;
  if (player[stat] >= (stat === 'str' ? MAX_STRENGTH : Number.MAX_SAFE_INTEGER)) return null;
  const stats = stat === 'str' ? statsFromStrength(player.str + 1) : undefined;
  return withResources({
    ...player, ...stats,
    currentHp: stats?.maxHp ?? player.currentHp,
    [stat]: player[stat] + 1,
    spentStatPoints: player.spentStatPoints + 1,
  }, player.xp, player.bld);
}
