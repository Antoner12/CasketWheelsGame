import type { CombatOpponentInit } from '../../combat/combat-system.ts';

export const dummyEnemy = {
  stats: {
    id: 'entity-1',
    name: 'Дамми Враг',
    instrumentalName: 'Дамми Врагом',
    maxHp: 10,
    atk: 2,
    lck: 0,
    def: 0,
  } satisfies CombatOpponentInit,
  portrait: 'sprites/Enemy_entity1.png',
} as const;
