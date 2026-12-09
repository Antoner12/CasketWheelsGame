export interface CombatEntity {
  readonly id: string;
  readonly name: string;
  readonly lck: number;
  readonly atk: number;
  readonly def: number;
  readonly maxHp: number;
  readonly currentHp: number;
}

export interface PlayerEntity extends CombatEntity {
  readonly str: number;
  readonly xp: number;
  readonly rub: number;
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
  readonly id: string;
  readonly name: string;
  readonly str: number;
  readonly lck?: number;
  readonly def?: number;
  readonly currentHp?: number;
  readonly xp?: number;
  readonly rub?: number;
  readonly spentStatPoints?: number;
}

export type OpponentEntityInit =
  Pick<CombatEntity, 'id' | 'name' | 'atk' | 'maxHp'> &
  Partial<Pick<OpponentEntity, 'lck' | 'def' | 'currentHp' | 'instrumentalName'>>;

export type PlayerStatEdit = Partial<Pick<PlayerEntity, PrimaryStat | 'currentHp' | 'xp' | 'rub'>>;
export type OpponentStatEdit = Partial<Pick<CombatEntity, 'lck' | 'atk' | 'def' | 'maxHp' | 'currentHp'>>;

const HP_PER_STR = 5;
const XP_PER_LEVEL = 10;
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

export function createPlayer({
  id,
  name,
  str,
  lck = 0,
  def = 0,
  xp = 0,
  rub = 0,
  spentStatPoints = 0,
  currentHp = str * HP_PER_STR,
}: PlayerEntityInit): PlayerEntity {
  validateStat('STR', str, 1, MAX_STRENGTH);
  validateStat('LCK', lck, Number.MIN_SAFE_INTEGER);
  validateStat('DEF', def);
  validateStat('XP', xp);
  validateStat('RUB', rub);
  validateStat('Spent stat points', spentStatPoints);

  const earnedPoints = Math.floor(xp / XP_PER_LEVEL);
  return withHp({
    id, name, str, lck, atk: str, def, maxHp: str * HP_PER_STR, currentHp, xp, rub,
    level: earnedPoints + 1,
    availableStatPoints: Math.max(0, earnedPoints - spentStatPoints),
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

  return withHp({ id, name, instrumentalName, lck, atk, def, maxHp, currentHp }, currentHp);
}

export function spendStatPoint(player: PlayerEntity, stat: PrimaryStat): PlayerEntity | null {
  if (player.availableStatPoints === 0) return null;
  return createPlayer({
    ...player,
    [stat]: player[stat] + 1,
    spentStatPoints: player.spentStatPoints + 1,
  });
}
