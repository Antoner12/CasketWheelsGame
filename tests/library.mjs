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
// Isolate individual mechanics from opening Cancel, Reflection and Echo.
// Encounter integration tests use the unmodified library above.
const neutral = loadLibrary(Object.fromEntries(Object.entries(files).map(([path, card]) =>
  [path, 'Passive' in card ? { ...card, Passive: null } : card])));
export const testCombatants = testBattle(neutral).participants;

export function createTestBattle(character, enemy, casket, deferred) {
  const { participants, location } = testBattle(neutral, character, enemy, casket);
  return new CombatSystem(participants.player, participants.opponent, location, {}, undefined, deferred);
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
