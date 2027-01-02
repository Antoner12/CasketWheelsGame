import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestBattle, library } from './library.mjs';
import { RewardSession, credit } from '../src/rewards/session.ts';
import { rewardPool, treasurePool } from '../src/rewards/cards.ts';
import { forceSpin } from '../src/combat/forced-spin.ts';
import { PlayerProgress } from '../src/progression.ts';
import { testBattle } from '../src/encounters/test-battle.ts';

const symbols = rewardPool.entries.map(card => card.symbol);
const triple = id => forceSpin(symbols, id, 3);
function reward(random = () => 0, player = {}, overrides = {}) {
  const { participants } = testBattle(library, 'Scel1', 'Dog1');
  const bounty = { xp: 3, bld: 10 };
  const catalog = { ...participants.player.catalog, ...overrides };
  return new RewardSession({ ...credit({ ...participants.player, ...player }, bounty), bounty, catalog }, random);
}
function settle(r, roll) {
  assert.ok(r.roll(false, roll));
  r.reelStopped(2);
  r.reelStopped(3);
  return r.accept();
}

test('Dog1 victory + triple XP pays 12 XP and 10 blood once, regardless of repeated callbacks', () => {
  const b = createTestBattle('Scel1', 'Dog1');
  assert.equal(b.beginRewards(), undefined);
  b.updateOpponent({ currentHp: 0 });
  const r = b.beginRewards();
  assert.deepEqual(r.context.granted, { xp: 3, bld: 10 });
  assert.equal(b.beginRewards(), undefined);
  assert.equal(b.finishRewards(r), false);
  assert.equal(b.forceVictory(), false);
  settle(r, triple('XP'));
  assert.equal(r.accept(), undefined);
  assert.equal(r.roll(), undefined);
  assert.ok(b.finishRewards(r));
  assert.equal(b.finishRewards(r), false);
  assert.deepEqual([b.state.player.xp, b.state.player.bld, b.state.player.availableStatPoints], [12, 10, 1]);
});

test('forced victory preserves enemy HP, rewind invalidates old rewards, defeat has none', () => {
  const b = createTestBattle('Scel1', 'Dog1');
  const { rewind } = b.captureStart();
  assert.ok(b.forceVictory());
  assert.equal(b.state.opponent.currentHp, 10);
  const old = b.beginRewards();
  settle(old, triple('CASKET'));
  rewind();
  assert.equal(b.finishRewards(old), false);
  assert.equal(b.state.player.bld, 0);
  b.updatePlayer({ currentHp: 0 });
  assert.equal(b.beginRewards(), undefined);
  assert.equal(b.forceVictory(), false);
});

test('reroll costs, availability, cancellation of all provisional drops and resource gains', () => {
  let draws = 0;
  const r = reward(() => { draws++; return 0; }, { bld: 200 });
  assert.ok(r.activate('wager'));
  assert.ok(r.activate('frenzy'));
  assert.equal(r.player.bld, 160);
  r.roll(false, triple('TRS'));
  assert.equal(r.roll(true), undefined);
  r.reelStopped(2);
  r.roll(true, triple('XP'));
  assert.equal(r.player.bld, 120);
  r.reelStopped(3);
  assert.equal(r.turn.reroll.cost, 80);
  r.roll(true, ['XP','CASKET','CASKET']);
  assert.equal(r.player.xp, 3);
  assert.equal(r.accept(), undefined);
  r.reelStopped(3);
  assert.deepEqual(r.accept().granted, { xp: 6, bld: 60 });
  assert.equal(draws, 0);
  assert.equal(r.player.bld, 100);
});

test('weighted natural draw and independent treasures ignore luck', () => {
  for (const lck of [-100, 0, 100]) {
    const samples = [.8,.99,.9,0,.3,.6,0];
    const r = reward(() => samples.shift(), { lck });
    const result = settle(r);
    assert.deepEqual(result.drops.map(d => d.id), ['Bld_treasure','XP_treasure','Trinket_treasure']);
    assert.equal(samples.length, 0);
    assert.deepEqual(result.granted, { xp: 3, bld: 5 });
  }
  const samples = [.3999, .4, .8];
  assert.deepEqual(reward(() => samples.shift()).roll(), ['XP','CASKET','TRS']);
});

test('all drops use post-bounty level even after XP crosses further thresholds', () => {
  const r = reward(() => .4, { xp: 7 });
  assert.equal(r.player.level, 2);
  const result = settle(r, triple('TRS'));
  assert.deepEqual(result.drops.map(d => d.amount), [6, 6, 6]);
  assert.equal(r.player.level, 3);
});

for (const [count, mods, roll] of [
  [1, [], ['TRS','XP','TRS']], [2, [], ['TRS','TRS','XP']], [3, [], triple('TRS')],
  [4, ['wager'], ['TRS','TRS','XP']], [5, ['frenzy'], triple('TRS')],
  [6, ['wager'], triple('TRS')], [10, ['wager','frenzy'], triple('TRS')],
]) test('treasure count ' + count + ' respects standard multipliers', () => {
  const r = reward(() => 0, { bld: 100 });
  mods.forEach(m => assert.ok(r.activate(m)));
  const result = settle(r, roll);
  assert.equal(result.drops.length, count);
  assert.equal(result.granted.bld, 5 * count);
});

test('empty catalogs redistribute relative weights and never yield unavailable items', () => {
  const r = reward(() => .99, {}, { items: new Map(), trinkets: new Map() });
  assert.equal(r.pool.totalWeight, 60);
  assert.equal(settle(r, triple('TRS')).granted.xp, 9);
  assert.equal(treasurePool({ items: new Map(), trinkets: new Map([['x',{}]]) }).totalWeight, 90);
  assert.equal(reward(() => .99, {}, { trinkets: new Map() }).pool.totalWeight, 70);
});

test('equipment and trinkets fill free slots, duplicates are retained and applied once', () => {
  const b = createTestBattle('Scel1', 'Dog1');
  b.forceVictory();
  const r = b.beginRewards();
  const samples = [.95,0,.95,0,.7,0];
  const session = new RewardSession(r.context, () => samples.shift());
  const { drops, player } = settle(session, triple('TRS'));
  const [a, b2, c] = drops;
  assert.equal(a.itemId, b2.itemId);
  assert.deepEqual(player.inventory.reserve, [a.itemId]);
  assert.ok(Object.values(player.inventory).includes(c.itemId));
  assert.ok(Object.values(player.inventory).includes(a.itemId));
  assert.equal(b.finishRewards(session), false);
  assert.equal(b.state.player.inventory.reserve, undefined);
});

test('RewDeb edits affect only future draws, restart and original progress stay pristine', () => {
  const p = new PlayerProgress(library);
  const r = reward();
  const initial = r.context.player;
  r.edit('level', 4);
  r.edit('xp', 20);
  r.edit('bld', 25);
  assert.equal(r.player.bld, 10);
  assert.equal(r.player.xp, 33);
  r.edit('blood', 100);
  r.activate('frenzy');
  const result = settle(r, ['XP','TRS','CASKET']);
  assert.deepEqual(result.granted, { xp: 20, bld: 45 });
  assert.equal(r.edit('blood',0), false);
  assert.deepEqual(new RewardSession(r.context).player, initial);
  assert.equal(p.prepare(initial).xp, 0);
  assert.equal(library.enemies.get('Dog1').XP_Bounty, 3);
});

test('victory by attack, item awards and blood carry to next encounter and rewind restores inventory', () => {
  const b = createTestBattle('Scel1', 'Dog1');
  const progress = new PlayerProgress(library);
  const { rewind } = progress.beginEncounter(b);
  b.updateOpponent({ currentHp: 1 });
  b.startSpin(['ATK','ATK','ATK']);
  b.reelStopped(3);
  b.acceptSpin();
  assert.equal(b.beginRewards(), undefined);
  b.completeTurn();
  const r = b.beginRewards(() => .99);
  const result = settle(r, ['TRS','XP','XP']);
  assert.ok(b.finishRewards(r));
  const card = b.catalog.items.get(result.drops[0].itemId);
  const stat = card.Stat.toLowerCase();
  assert.equal(b.state.player[stat], b.state.baseStats.player[stat] + card.Stat_gain);
  progress.rememberVictory(b.state.player);
  const template = testBattle(library, 'Scel1','Dog1').participants.player;
  const next = progress.prepare(template);
  assert.deepEqual(next.inventory, b.state.player.inventory);
  assert.deepEqual([next.xp, next.bld], [3,10]);
  rewind();
  assert.deepEqual(progress.prepare(template), template);
});

test('invalid reward symbols and unaffordable purchases leave the pending roll untouched', () => {
  const r = reward();
  const initial = r.player;
  assert.equal(r.activate('frenzy'), false);
  assert.throws(() => r.roll(false, ['XP','ATK','TRS']), RangeError);
  assert.equal(r.player, initial);
  r.activate('wager');
  r.roll(false, triple('CASKET'));
  r.reelStopped(3);
  assert.equal(r.roll(true), undefined);
  assert.equal(r.accept().player.bld, 60);
});
