import test from 'node:test';
import assert from 'node:assert/strict';
import { PlayerProgress } from '../src/progression.ts';
import { CombatSystem } from '../src/combat/combat-system.ts';
import { DeferredEffects, DeferredShields } from '../src/combat/deferred.ts';
import { resolveAbility } from '../src/content/ability.ts';
import { deferredRows } from '../src/ui/deferred.ts';
import { createTestBattle, library, testCombatants } from './library.mjs';

const deferredLabels = queue => deferredRows(queue).map(row => row.text);
const ability = (id, role = 'player') => resolveAbility(library, id, role);

function turn(b, symbol) {
  assert.ok(b.startSpin([symbol, symbol, symbol]));
  b.reelStopped(2);
  b.reelStopped(3);
  assert.ok(b.acceptSpin());
  b.completeTurn();
  b.prepareTurn();
}

test('multiple choices retain XP overflow, recalculate STR and preserve live effects', () => {
  const progress = new PlayerProgress(library);
  const b = createTestBattle();
  b.updatePlayer({ currentHp: 1, xp: 57 });
  b.castAbility(ability('AtkBoost'));
  assert.equal(b.state.player.availableStatPoints, 5);
  for (const stat of ['def', 'def', 'lck', 'lck']) progress.allocate(stat, b);
  assert.equal(b.state.player.currentHp, 1);
  assert.equal(b.state.player.def, 3);
  assert.equal(b.state.player.shld, 6);
  assert.equal(b.state.player.lck, 8);
  assert.equal(b.state.baseStats.player.lck, 3);
  assert.equal(b.state.activeEffects.find(e => e.id === 'LVLUP_LCK:0').stacks, 6);
  const p = progress.allocate('str', b);
  assert.deepEqual([p.str, p.atk, p.currentHp, p.maxHp, p.shld], [3, 5, 15, 15, 6]);
  assert.deepEqual([p.xp, p.level, p.availableStatPoints], [57, 6, 0]);
  assert.equal(progress.allocate('def', b), null);
  assert.equal(progress.deferred.entries.length, 0);
  b.restart({ keepStats: true });
  assert.deepEqual([b.state.player.lck, b.state.player.shld, b.state.player.atk], [3, 0, 3]);
  b.updatePlayer({ xp: 60 });
  assert.equal(b.state.player.availableStatPoints, 1);
});

test('out-of-combat choices are session-specific and do not modify cards or equipment', () => {
  const progress = new PlayerProgress(library);
  const template = testCombatants.player;
  const before = JSON.stringify(library.characters.get(template.id));
  progress.setExperience(53);
  let p = { ...progress.prepare(template), currentHp: 1 };
  for (const stat of ['def', 'def', 'lck', 'lck', 'str']) p = progress.allocate(stat, p);
  assert.deepEqual([p.currentHp, p.maxHp, p.def, p.shld, p.lck], [15, 15, 3, 0, 3]);
  assert.deepEqual(deferredLabels(progress.deferred), ['Игрок · 6 SHLD', 'Игрок · +5 LCK (6 ходов)']);
  const start = () => {
    const b = new CombatSystem(progress.prepare(template), testCombatants.opponent);
    progress.deferred.activate(b);
    return b;
  };
  const b = start();
  assert.equal(progress.deferred.entries.length, 0);
  assert.deepEqual([b.state.player.shld, b.state.player.lck, b.state.player.xp], [6, 8, 53]);
  const next = start();
  assert.deepEqual([next.state.player.shld, next.state.player.lck, next.state.player.def], [0, 3, 3]);
  assert.equal(next.state.player.availableStatPoints, 0);
  assert.deepEqual(new PlayerProgress(library).prepare(template), template);
  assert.equal(JSON.stringify(library.characters.get(template.id)), before);
});

test('XP earned on a stun spin opens a point only after the turn, with no free heal', () => {
  const b = createTestBattle();
  b.updatePlayer({ xp: 9, currentHp: 4 });
  turn(b, 'CASKET');
  turn(b, 'XP');
  assert.equal(b.state.player.xp, 12);
  const progress = new PlayerProgress(library);
  progress.allocate('def', b);
  assert.deepEqual([b.state.player.shld, b.state.player.currentHp], [3, 4]);
  assert.equal(b.state.stunSpinsRemaining, 2);
});

test('post-battle level rewards wait for a new encounter, including a keep-stats restart', () => {
  const b = createTestBattle();
  const progress = new PlayerProgress(library);
  b.updateOpponent({ currentHp: 0 });
  b.updatePlayer({ xp: 20 });
  progress.allocate('def', b);
  progress.allocate('lck', b);
  assert.equal(b.state.status, 'victory');
  assert.deepEqual([b.state.player.shld, b.state.player.lck], [0, 2]);
  b.restart({ keepStats: true });
  progress.deferred.activate(b);
  assert.deepEqual([b.state.player.shld, b.state.player.lck], [3, 7]);
});

test('queued library casts use ordinary durations and independent shield portions exactly once', () => {
  const q = new DeferredEffects();
  const b = createTestBattle('Scel1', 'StrDummy');
  q.add(ability('LVLUP_SHLD'), 2);
  q.add(ability('LVLUP_LCK'), 2);
  assert.deepEqual([b.state.player.shld, b.state.player.lck], [0, 1]);
  q.activate(b);
  q.activate(b);
  assert.deepEqual(b.state.player.shieldChunks.map(c => c.remaining), [3, 3]);
  for (let i = 6; i > 0; i--) {
    assert.equal(b.state.activeEffects[0].stacks, i);
    assert.equal(b.state.player.lck, 6);
    turn(b, 'ATK');
  }
  assert.equal(b.state.player.lck, 1);
  assert.deepEqual(b.state.activeEffects, []);
  b.restart();
  q.activate(b);
  assert.deepEqual([b.state.player.shld, b.state.player.lck], [0, 1]);
});

test('deferred periodic damage waits for the normal tick and follows native magnitude decay', () => {
  const b = createTestBattle();
  const q = new DeferredEffects();
  q.add(ability('GraveMiasm', 'opponent'), 2);
  assert.deepEqual(deferredLabels(q), ['Игрок · −4 HP (2 хода)']);
  q.activate(b);
  assert.equal(b.state.player.currentHp, 10);
  assert.equal(b.history.length, 0);
  turn(b, 'CASKET');
  assert.equal(b.state.player.currentHp, 6);
  turn(b, 'XP');
  assert.equal(b.state.player.currentHp, 4);
});

test('deferred special abilities preserve caster, stun strength and order', () => {
  const q = new DeferredEffects();
  q.add(ability('Reflection', 'opponent'), 2);
  q.add(ability('Cancel'), 3);
  q.add(ability('Stun_3'));
  q.add(ability('Stun_1'));
  const b = createTestBattle();
  q.activate(b);
  assert.deepEqual(b.state.impacts.opponent, { Reflection: 2, Cancel: 3, Echo: 0, IgnoreDef: 0, Piercing: 0, AbiSwap: 0, Unkillable: 0 });
  assert.deepEqual(b.state.stunQueue.map(s => s.slotsMultiplier), [5, 1]);
  assert.equal(b.state.stunSpinsRemaining, 2);
});

test('two deferred LifeStrikes repeat both effects without replacing casts by a combo', () => {
  const q = new DeferredEffects();
  q.add(ability('LifeStrike'), 2);
  const b = createTestBattle();
  q.activate(b);
  assert.equal(b.state.opponent.currentHp, 4);
  assert.equal(b.state.activeEffects[0].stacks, 4);
});

test('XP from the winning Frenzy turn queues a level bonus for the next fight', () => {
  const b = createTestBattle();
  const progress = new PlayerProgress(library);
  b.updatePlayer({ xp: 9 });
  b.updateOpponent({ currentHp: 1 });
  turn(b, 'CASKET');
  b.toggleDebugModifier('frenzy');
  assert.ok(b.startSpin(['XP', 'POWER_ATK', 'BLD']));
  b.reelStopped(2);
  b.reelStopped(3);
  b.acceptSpin();
  assert.equal(b.state.status, 'victory');
  assert.equal(progress.allocate('lck', b), null);
  b.completeTurn();
  assert.equal(progress.allocate('lck', b).lck, 2);
  assert.deepEqual(b.state.activeEffects, []);
  assert.deepEqual(deferredLabels(progress.deferred), ['Игрок · +5 LCK (3 хода)']);
});

test('victory pays the configured bounty once, including a level threshold', () => {
  for (const [id, bounty, blood] of [['Dummy', 5, 10], ['Dog1', 3, 10], ['StrDummy', 10, 100]]) {
    const b = createTestBattle('Scel1', id);
    b.updatePlayer({ xp: 10 - bounty, bld: 7 });
    b.updateOpponent({ currentHp: 1 });
    if (b.state.opponent.shld) turn(b, 'ATK');
    turn(b, 'ATK');
    assert.equal(b.state.status, 'victory');
    assert.equal(b.state.victoryXp, bounty);
    assert.equal(b.state.victoryBld, blood);
    assert.equal(b.state.player.bld, 7 + blood);
    assert.equal(b.state.player.availableStatPoints, 1);
    b.updatePlayer({ def: 4 });
    assert.equal(b.state.player.xp, 10);
    b.restart({ keepStats: true });
    assert.equal(b.state.victoryXp, undefined);
    assert.equal(b.state.victoryBld, undefined);
    assert.equal(b.state.player.bld, 7 + blood);
    const penalty = b.escape();
    assert.equal(b.state.player.bld, 7 + blood - penalty.bldLoss);
    assert.equal(b.state.player.xp, 10);
  }
  const lost = createTestBattle();
  lost.updatePlayer({ currentHp: 0 });
  assert.equal(lost.state.player.xp, 0);
  assert.equal(lost.state.player.bld, 0);
});

test('removing a grouped row keeps other targets and components intact', () => {
  const q = new DeferredEffects();
  q.add(ability('Zombies'));
  q.add(ability('Zombies'));
  q.add(ability('LifeStrike'));
  q.add(ability('Reflection'));
  for (const i of [3, 1, 0]) q.remove(deferredRows(q)[i].key);
  const b = createTestBattle();
  q.activate(b);
  assert.equal(b.state.player.currentHp, 10);
  assert.equal(b.state.opponent.currentHp, 7);
  assert.equal(b.state.activeEffects.length, 0);
  assert.equal(b.state.impacts.player.Reflection, 1);
  q.add(ability('Stun_1'));
  q.clear();
  assert.deepEqual(deferredRows(q), []);
});

test('reset clears progression and earned bonuses while keeping manual queue entries and enemy state', () => {
  const progress = new PlayerProgress(library);
  progress.setExperience(10);
  progress.allocate('def', progress.prepare(testCombatants.player));
  progress.deferred.add(ability('LVLUP_SHLD'));
  progress.reset();
  assert.deepEqual(deferredLabels(progress.deferred), ['Игрок · 3 SHLD']);
  assert.deepEqual(progress.prepare(testCombatants.player), testCombatants.player);
  const b = createTestBattle();
  b.updatePlayer({ str: 12, currentHp: 4, def: 45, bld: 150, xp: 20 });
  progress.allocate('lck', b);
  progress.allocate('def', b);
  b.castAbility(ability('ScaryBark', 'opponent'));
  const enemy = b.state.opponent;
  b.resetPlayer(testCombatants.player);
  assert.deepEqual(b.state.player, createTestBattle().state.player);
  assert.equal(b.state.opponent, enemy);
  assert.deepEqual(b.state.activeEffects.map(e => e.target), ['opponent']);
});

test('innate grants follow loadout and progression, exclusions last one encounter only', () => {
  const shields = new DeferredShields();
  const hero = { ...testCombatants.player, def: 54 };
  const enemy = { ...testCombatants.opponent, def: 10 };
  const progress = new PlayerProgress(library);
  assert.deepEqual(shields.entries(hero.def, 4).map(e => e.amount), [10]);
  progress.setExperience(10);
  progress.allocate('def', progress.prepare(hero));
  const player = progress.prepare(hero);
  assert.deepEqual(shields.entries(player.def, enemy.def).map(e => e.amount), [11, 2]);
  shields.remove('player');
  assert.deepEqual(shields.entries(player.def, enemy.def).map(e => e.target), ['opponent']);
  const b = new CombatSystem(player, enemy, {}, {}, shields);
  progress.deferred.activate(b);
  assert.deepEqual([b.state.player.shld, b.state.opponent.shld], [3, 2]);
  assert.equal(shields.hasRemoved, false);
  b.restart();
  assert.deepEqual([b.state.player.shld, b.state.opponent.shld], [11, 2]);
  shields.remove('opponent');
  const next = new CombatSystem(player, enemy, {}, {}, shields);
  assert.deepEqual([next.state.player.shld, next.state.opponent.shld], [11, 0]);
  next.restart({ keepStats: true });
  assert.deepEqual([next.state.player.shld, next.state.opponent.shld], [11, 2]);
});

test('both innate grants can be disabled or restored independently of library casts', () => {
  const shields = new DeferredShields();
  shields.remove('player');
  shields.remove('opponent');
  assert.deepEqual(shields.entries(5, 5), []);
  shields.restore('player');
  assert.deepEqual(shields.entries(5, 5).map(e => e.target), ['player']);
  shields.reset();
  assert.equal(shields.entries(5, 5).length, 2);
});
