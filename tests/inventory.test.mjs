import test from 'node:test';
import assert from 'node:assert/strict';
import { CombatSystem } from '../src/combat/combat-system.ts';
import { categories, emptyInventory, optionsFor } from '../src/combat/inventory.ts';
import { resolveAbility } from '../src/content/ability.ts';
import { PlayerProgress } from '../src/progression.ts';
import { createTestBattle, library, testCombatants } from './library.mjs';

const loadout = {
  armor: 'RustyBucketArmor', weapon: 'RustyShovelWeapon', charm: 'FlowerCharm',
  attack: 'PebbleTrinket', survival: 'VodkaBottleTrinket', misc: 'OldMirrorTrinket',
};
const card = (id, role = 'player') => resolveAbility(library, id, role);
const stun = (b, turns = 1) => b.grantSpecial(card('Stun_1'), 'opponent', turns);
function finish(b) {
  b.beginOverTime();
  b.completeTurn();
  b.prepareTurn();
}
function use(b, slot) {
  assert.ok(b.openItems());
  const result = b.useItem(slot);
  assert.ok(result);
  assert.equal(b.useItem(slot), null);
  assert.equal(b.turn.reroll.status, 'locked');
  assert.equal(b.reroll(['XP', 'XP', 'XP']), false);
  assert.equal(b.startSpin(['XP', 'XP', 'XP']), false);
  finish(b);
  return result;
}
function spin(b, symbols = ['XP', 'BLD', 'XP']) {
  assert.ok(b.startSpin(symbols));
  b.reelStopped(3);
  const r = b.acceptSpin();
  finish(b);
  return r;
}
function withItems() {
  const b = createTestBattle();
  for (const slot of ['attack', 'survival', 'misc']) b.setInventorySlot(slot, loadout[slot]);
  return b;
}

test('six serializable empty slots, category-driven options and rejection of invalid assignments', () => {
  const b = createTestBattle();
  assert.deepEqual(b.state.player.inventory, emptyInventory);
  assert.equal(Object.keys(emptyInventory).length, 6);
  assert.ok(Object.isFrozen(b.state.player.inventory));
  for (const [slot, id] of Object.entries(loadout)) {
    const cards = optionsFor(b.catalog, slot);
    assert.ok(cards.some(card => card.ID === id));
    assert.ok(cards.every(card => card.Category === categories[slot]));
    assert.throws(() => b.setInventorySlot(slot, 'unregistered'), RangeError);
    assert.throws(() => b.setInventorySlot(slot, slot === 'attack' ? loadout.weapon : loadout.attack), RangeError);
    assert.ok(b.setInventorySlot(slot, id));
  }
  assert.deepEqual(JSON.parse(JSON.stringify(b.state.player.inventory)), loadout);
  assert.throws(() => new CombatSystem({ ...testCombatants.player, inventory: { ...loadout, attack: loadout.misc } },
    testCombatants.opponent), RangeError);
});

test('equipment projects over base stats without stacking on repeated edits or changing the template', () => {
  const b = createTestBattle();
  const base = b.state.baseStats;
  const stats = () => ['def', 'atk', 'lck'].map(key => b.state.player[key]);
  for (const slot of ['armor', 'weapon', 'charm']) {
    b.setInventorySlot(slot, loadout[slot]);
    b.setInventorySlot(slot, loadout[slot]);
  }
  assert.deepEqual(stats(), [2, 3, 2]);
  assert.equal(b.state.baseStats, base);
  assert.equal(b.slotDistribution.effectiveLuck, 1);
  b.setInventorySlot('weapon', 'Dummy Weapon');
  assert.deepEqual(stats(), [2, 7, 2]);
  b.setInventorySlot('weapon', null);
  b.setInventorySlot('armor', null);
  b.setInventorySlot('charm', null);
  assert.deepEqual(stats(), [1, 2, 1]);
  assert.deepEqual(testCombatants.player.inventory, emptyInventory);
});

test('level-up, stat editor, dynamic DEF to ATK, cleanses and reset preserve independent gear contributions', () => {
  const b = createTestBattle();
  b.setInventorySlot('weapon', loadout.weapon);
  b.applyEffect({
    id: 'scale', name: 'Scale', attribute: 'atk', target: 'player', frequency: 'once', restore: true,
    value: { Parameter: 'DEF', Source: 'target', Mode: 'dynamic', Sign: 1 },
    restacking: 'Duration', comboStacking: false, stacks: 1, unit: 'attack',
  });
  assert.equal(b.state.player.atk, 4);
  b.setInventorySlot('armor', loadout.armor);
  assert.equal(b.state.player.atk, 5);
  b.updatePlayer({ xp: 10, def: 3 });
  assert.ok(b.allocate('str'));
  assert.equal(b.state.player.atk, 3 + 1 + 4);
  b.castAbility(card('SelfCleanse'));
  assert.deepEqual([b.state.player.atk, b.state.player.def], [4, 4]);
  b.resetPlayer(testCombatants.player);
  assert.deepEqual([b.state.player.atk, b.state.player.def], [3, 2]);
  assert.equal(b.state.baseStats.player.def, 1);
});

test('session inventory, Rewind, restart and innate shields never duplicate bonuses', () => {
  const p = new PlayerProgress(library);
  const first = createTestBattle();
  first.setInventorySlot('armor', 'Dummy Armor');
  first.setInventorySlot('weapon', loadout.weapon);
  first.setInventorySlot('attack', loadout.attack);
  assert.equal(first.state.player.shld, 0);
  p.rememberInventory(first.state.player);
  const b = new CombatSystem(p.prepare(testCombatants.player), testCombatants.opponent);
  const { rewind } = p.beginEncounter(b);
  const start = b.state;
  assert.deepEqual([start.player.def, start.player.shld, start.player.atk], [6, 1, 3]);
  b.setInventorySlot('armor', null);
  b.setInventorySlot('attack', null);
  p.rememberInventory(b.state.player);
  assert.equal(b.state.player.shld, 1);
  rewind();
  assert.deepEqual(b.state, start);
  assert.deepEqual(p.prepare(testCombatants.player).inventory, start.player.inventory);
  for (let i = 0; i < 3; i++) {
    b.restart({ keepStats: true });
    assert.deepEqual(b.state, start);
  }
  assert.deepEqual(new PlayerProgress(library).prepare(testCombatants.player).inventory, emptyInventory);
});

test('opening an empty casket locks spins, empty slots do nothing, cancellation is free', () => {
  const b = createTestBattle();
  assert.equal(b.openItems(), false);
  assert.equal(b.useItem('attack'), null);
  stun(b, 3);
  const before = b.state;
  assert.ok(b.openItems());
  assert.equal(b.startSpin(['XP', 'XP', 'XP']), false);
  assert.equal(b.setInventorySlot('attack', loadout.attack), false);
  for (const slot of ['attack', 'survival', 'misc', 'armor']) assert.equal(b.useItem(slot), null);
  assert.ok(b.cancelItems());
  assert.equal(b.state, before);
  assert.equal(b.history.length, 0);
  assert.ok(b.turn.canOpenItems);
});

test('shield is reusable and access resets only when the entire stun queue expires', () => {
  const b = withItems();
  stun(b, 1);
  b.castAbility(card('Stun_3'), 2);
  const r = use(b, 'survival');
  assert.equal(r.events[0].shieldChange, 3);
  assert.equal(b.state.player.shieldChunks[0].source, 'Бутылка водки');
  assert.equal(b.state.stunSpinsRemaining, 2);
  assert.equal(b.openItems(), false);
  b.setInventorySlot('survival', null);
  b.setInventorySlot('survival', loadout.survival);
  stun(b);
  assert.equal(b.openItems(), false);
  for (let n = 0; n < 3; n++) {
    assert.equal(b.openItems(), false);
    spin(b);
  }
  assert.equal(b.slotMode, 'normal');
  assert.equal(b.openItems(), false);
  stun(b);
  use(b, 'survival');
  assert.equal(b.state.player.shld, 6);
  assert.equal(b.state.player.inventory.survival, loadout.survival);
  assert.equal(b.history.length, 3);
});

test('mirror stacks on a new series after cleanse, without spending or duplicating the item', () => {
  const b = withItems();
  stun(b, 3);
  const result = use(b, 'misc');
  assert.deepEqual(result.impact, { kind: 'Reflection', stacks: 1, target: 'player' });
  assert.equal(b.state.impacts.player.Reflection, 1);
  assert.equal(b.openItems(), false);
  b.castAbility(card('Cleanse'));
  stun(b);
  use(b, 'misc');
  assert.equal(b.state.impacts.player.Reflection, 2);
  assert.equal(b.state.player.inventory.misc, loadout.misc);
});

test('pebble deals five raw HP via SMP and respects DEF, SHLD and Reflection', () => {
  const b = withItems();
  b.updateOpponent({ def: 2 });
  stun(b);
  assert.equal(use(b, 'attack').events[0].hpChange, -3);
  b.castAbility(card('GhostShld', 'opponent'));
  stun(b);
  const [blocked] = use(b, 'attack').events;
  assert.deepEqual([blocked.shieldChange, blocked.hpChange], [-3, 0]);
  b.castAbility(card('Reflection', 'opponent'));
  stun(b);
  const [reflected] = use(b, 'attack').events;
  assert.deepEqual([reflected.recipient, reflected.reflections, reflected.hpChange], ['player', 1, -4]);
  assert.equal(b.state.opponent.currentHp, 7);
});

test('Cancel consumes a full turn, ticks active SMP and does not advance attack clocks', () => {
  const b = withItems();
  b.castAbility(card('Cancel', 'opponent'));
  b.castAbility(card('GraveMiasm'), 2);
  b.castAbility(card('AtkBoost'));
  b.castAbility(card('Echo'));
  stun(b, 3);
  const r = use(b, 'attack');
  assert.equal(r.cancelled, true);
  assert.equal(r.itemId, loadout.attack);
  assert.ok(!('symbols' in r));
  assert.deepEqual(r.events, []);
  assert.equal(b.history[0], r);
  assert.equal(b.state.impacts.player.Cancel, 0);
  assert.equal(b.state.impacts.player.Echo, 1);
  assert.equal(b.state.opponent.currentHp, 6);
  assert.equal(b.state.stunSpinsRemaining, 2);
  assert.equal(b.openItems(), false);
  assert.equal(b.state.player.atk, 4);
  assert.equal(b.state.activeEffects.find(e => e.id.startsWith('AtkBoost')).stacks, 1);
  assert.equal(b.state.activeEffects.find(e => e.id.startsWith('GraveMiasm')).stacks, 1);
});

for (const mods of [[], ['wager'], ['frenzy'], ['wager', 'frenzy']]) {
  test('item always casts once and preserves the prepaid next spin with ' + (mods.join('+') || 'no modifiers'), () => {
    const b = withItems();
    b.updatePlayer({ bld: 200 });
    stun(b, 2);
    for (const mod of mods) assert.ok(b.activate(mod));
    const paid = b.state.player.bld;
    assert.ok(b.openItems());
    assert.ok(b.cancelItems());
    b.castAbility(card('Echo'));
    const r = use(b, 'attack');
    assert.equal(r.events.length, 1);
    assert.equal(b.state.opponent.currentHp, 5);
    assert.equal(b.state.impacts.player.Echo, 1);
    assert.equal(b.state.player.bld, paid);
    for (const mod of mods) assert.equal(b.turn[mod].status, 'active');
    assert.equal(b.turn.rerollCount, 0);
    const next = spin(b, ['BLD', 'BLD', 'BLD']);
    const m = (mods.includes('wager') ? 2 : 1) * (mods.includes('frenzy') ? 5 : 3);
    assert.deepEqual(next.effects.map(e => e.multiplier), [m, m]);
    assert.equal(b.state.player.bld, paid + 20 * m);
    for (const mod of mods) assert.equal(b.turn[mod].status, 'available');
  });
}

test('item victory is checked after turn effects and grants the normal bounty exactly once', () => {
  const b = withItems();
  b.updateOpponent({ currentHp: 5 });
  b.castAbility(card('GraveMiasm', 'opponent'));
  stun(b);
  const r = use(b, 'attack');
  assert.equal(r.status, 'victory');
  assert.equal(b.state.player.currentHp, 8);
  assert.deepEqual([b.state.player.xp, b.state.player.bld], [5, 10]);
  assert.equal(b.openItems(), false);
  assert.equal(b.useItem('attack'), null);
});
