import type { CombatLocation } from '../../combat/combat-system.ts';

const dead = { name: 'Потревоженные мертвецы', icon: '🧟' };

export const cemetery = {
  environmentalWeight: 50,
  onEnvironmental: {
    ...dead,
    message: 'Вы потревожили мертвецов',
    scaleWithCombo: false,
    effects: () => [
      {
        ...dead, id: 'cemetery.damage', target: 'both', attribute: 'currentHp',
        value: -2, frequency: 'once', duration: 1, ignoreDef: true,
      },
      {
        ...dead, id: 'cemetery.defense', target: 'both', attribute: 'def',
        value: -1, frequency: 'once', duration: 3, restore: true,
      },
    ],
  },
} as const satisfies CombatLocation;
