import { readFileSync, readdirSync } from 'node:fs';
import { sep } from 'node:path';
import { CombatSystem } from '../src/combat/combat-system.ts';
import { loadLibrary } from '../src/content/library.ts';
import { testBattle } from '../src/encounters/test-battle.ts';

const dir = new URL('../src/content/', import.meta.url);
export const files = Object.fromEntries(readdirSync(dir, { recursive: true })
  .map((name) => name.split(sep).join('/'))
  .filter((name) => name.endsWith('.json'))
  .map((name) => [name, JSON.parse(readFileSync(new URL(name, dir), 'utf8'))]));
export const library = loadLibrary(files);
export const testCombatants = testBattle(library).participants;

export function createTestBattle(character, enemy, casket) {
  const { participants, location } = testBattle(library, character, enemy, casket);
  return new CombatSystem(participants.player, participants.opponent, location);
}

// Isolate HP damage tests from the Elder's starting shield without advancing a turn.
export function createUnshieldedElder(enemy) {
  const b = createTestBattle('ElderScel', enemy);
  b.applyEffect({
    id: 'drain', name: 'Drain', attribute: 'shld', value: -b.state.player.shld,
    target: 'player', frequency: 'once', unit: 'turn', stacks: 1,
    restacking: 'Duration', comboStacking: false,
  });
  return b;
}
