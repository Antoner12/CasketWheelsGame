export interface CombatEntity {
  readonly id: string;
  readonly name: string;
  readonly maxHp: number;
  readonly currentHp: number;
}

export type CombatRole = 'player' | 'opponent';

export type CombatEntityInit = Omit<CombatEntity, 'currentHp'> & {
  readonly currentHp?: number;
};

export function withHp(entity: CombatEntity, hp: number): CombatEntity {
  if (!Number.isFinite(hp)) {
    throw new RangeError('Current HP must be finite');
  }

  const currentHp = Math.min(entity.maxHp, Math.max(0, hp));
  return Object.freeze({ ...entity, currentHp });
}

export function createCombatEntity({
  id,
  name,
  maxHp,
  currentHp = maxHp,
}: CombatEntityInit): CombatEntity {
  if (!Number.isFinite(maxHp) || maxHp <= 0) {
    throw new RangeError('Maximum HP must be positive and finite');
  }
  return withHp({ id, name, maxHp, currentHp }, currentHp);
}
