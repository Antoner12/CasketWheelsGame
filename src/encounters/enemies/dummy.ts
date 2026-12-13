import type { CombatOpponentInit } from '../../combat/combat-system.ts';

const miasma = { name: 'Могильные миазмы', icon: '🧪' };

export const dummyEnemy = {
  stats: {
    id: 'entity-1',
    name: 'Дамми Враг',
    instrumentalName: 'Дамми Врагом',
    maxHp: 10,
    atk: 2,
    lck: 0,
    def: 0,
    secondaryAbility: {
      ...miasma,
      scaleWithCombo: false,
      effects: (_state, multiplier) => [{
        ...miasma, id: 'dummy.miasma', target: 'player', attribute: 'currentHp',
        value: -(2 + (multiplier - 1)), frequency: 'everyTurn', duration: 3, ignoreDef: true,
      }],
    },
  } satisfies CombatOpponentInit,
  portrait: 'sprites/Enemy_entity1.png',
} as const;
