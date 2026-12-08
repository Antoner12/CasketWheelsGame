import { CombatSystem } from '../combat/combat-system.ts';
import type { CombatEntityInit, CombatRole } from '../combat/entity.ts';

export const testCombatants = {
  player: { id: 'casket', name: 'Casket', maxHp: 10 },
  opponent: { id: 'entity-1', name: 'Entity 1', maxHp: 10 },
} as const satisfies Record<CombatRole, CombatEntityInit>;

export function createTestBattle(): CombatSystem {
  return new CombatSystem(testCombatants.player, testCombatants.opponent);
}
