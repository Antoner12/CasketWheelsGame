import { CombatSystem } from '../combat/combat-system.ts';
import type { CombatLocation, CombatOpponentInit } from '../combat/combat-system.ts';
import type { PlayerEntityInit } from '../combat/entity.ts';

export const testCombatants = {
  player: { id: 'casket', name: 'Casket', str: 2, lck: 0, def: 0, xp: 0, rub: 0 },
  opponent: { id: 'entity-1', name: 'Entity 1', maxHp: 10, atk: 2, lck: 0, def: 0 },
} as const satisfies { player: PlayerEntityInit; opponent: CombatOpponentInit };

export const testLocation = { environmentalWeight: 50 } as const satisfies CombatLocation;

export function createTestBattle(): CombatSystem {
  return new CombatSystem(testCombatants.player, testCombatants.opponent, testLocation);
}
