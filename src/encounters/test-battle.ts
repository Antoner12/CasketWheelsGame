import { CombatSystem } from '../combat/combat-system.ts';

export function createTestBattle(): CombatSystem {
  return new CombatSystem(
    { id: 'casket', name: 'Casket', maxHp: 10 },
    { id: 'entity-1', name: 'Entity 1', maxHp: 10 },
  );
}
