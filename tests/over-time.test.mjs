import assert from 'node:assert/strict';
import test from 'node:test';
import { CombatSystem } from '../src/combat/combat-system.ts';
import { normalizeEffect } from '../src/combat/over-time.ts';
import { createTestBattle, testCombatants } from '../src/encounters/test-battle.ts';

function effect(attribute, value, options = {}) {
  return {
    id: 'test.' + attribute, name: 'Test', icon: '*', target: 'player', attribute, value,
    frequency: 'once', duration: 3, ...options,
  };
}

function play(battle, action = 'ENV') {
  const symbols = typeof action === 'string' ? [action, action, action] : action;
  assert.ok(battle.startSpin(symbols));
  battle.reelStopped(2);
  battle.reelStopped(3);
  const result = battle.acceptSpin();
  battle.beginOverTime();
  battle.completeTurn();
  battle.prepareTurn();
  return result;
}

function plain() {
  return new CombatSystem(
    { id: 'p', name: 'P', str: 4, bld: 50 },
    { id: 'o', name: 'O', maxHp: 40, atk: 2 },
  );
}

const active = (battle) => battle.state.activeEffects;
const hp = (battle) => [battle.state.player.currentHp, battle.state.opponent.currentHp];
const tick = { frequency: 'everyTurn' };
const temporary = { restore: true };

test('normalizes instant, infinite and Ignore DEF options and rejects incompatible targets', () => {
  const once = normalizeEffect(effect('atk', -2, { infinite: true, ignoreDef: true }));
  assert.deepEqual([once.duration, once.infinite, once.ignoreDef], [1, false, false]);
  assert.equal(normalizeEffect(effect('currentHp', 1, { ignoreDef: true })).ignoreDef, false);
  assert.equal(normalizeEffect(effect('def', -1, { ...tick, infinite: true, restore: true })).restore, false);
  for (const attr of ['str', 'xp', 'bld']) {
    assert.throws(() => plain().applyEffect(effect(attr, 1, { target: 'both' })), RangeError);
  }
  assert.throws(() => plain().applyEffect(effect('atk', 1.5)), RangeError);
  assert.throws(() => plain().applyEffect(effect('atk', 1, { ...tick, duration: 0 })), RangeError);
});

test('one ID extends per target, independent IDs coexist and manual removal only restores its own delta', () => {
  const b = plain();
  const curse = effect('def', -1, { ...temporary, target: 'both' });
  b.applyEffect(curse);
  b.applyEffect({ ...curse, target: 'player', value: -7 });
  b.applyEffect(curse);
  assert.deepEqual(active(b).map((e) => [e.target, e.remaining, e.accumulated]),
    [['player', 7, -1], ['opponent', 5, -1]]);
  b.applyEffect(effect('def', 4, { ...temporary, id: 'guard' }));
  assert.equal(b.state.player.def, 3);
  b.updatePlayer({ def: 2 });
  b.removeEffect(curse.id, 'player');
  assert.equal(b.state.player.def, 6);
  assert.equal(b.state.opponent.def, -1);
  assert.equal(b.removeEffect(curse.id, 'player'), null);
  b.removeEffect('guard', 'player');
  assert.equal(b.state.player.def, 2);
});

test('STR and direct ATK/max HP project independently across edits, rewards and capped HP', () => {
  const b = plain();
  b.applyEffect(effect('str', 2, temporary));
  b.applyEffect(effect('atk', 3, temporary));
  b.applyEffect(effect('maxHp', 4, temporary));
  b.restoreHealth('player');
  b.updatePlayer({ xp: 9, lck: 3 });
  b.updateOpponent({ maxHp: 80 });
  const stats = () => {
    const { str, atk, maxHp, currentHp } = b.state.player;
    return [str, atk, maxHp, currentHp];
  };
  assert.deepEqual(stats(), [6, 9, 34, 34]);
  play(b, 'STUN');
  play(b, 'XP');
  assert.equal(b.state.player.level, 2);
  assert.deepEqual(stats(), [6, 9, 34, 34]);
  b.removeEffect('test.str', 'player');
  assert.deepEqual(stats(), [4, 7, 24, 24]);
  assert.equal(play(b, 'POWER_ATK').effects[0].hpChange, -24);
  assert.deepEqual(stats(), [4, 4, 20, 20]);
  b.applyEffect(effect('str', -100, temporary));
  assert.deepEqual(stats(), [1, 1, 5, 5]);
  b.removeEffect('test.str', 'player');
  assert.deepEqual(stats(), [4, 4, 20, 5]);
});

test('removing overlapping buffs and debuffs out of order cannot leave a hidden bonus at the ATK floor', () => {
  const b = plain();
  b.applyEffect(effect('atk', 5, { ...temporary, id: 'strong' }));
  b.applyEffect(effect('atk', -9, { ...temporary, id: 'weak' }));
  b.removeEffect('strong', 'player');
  assert.equal(b.state.player.atk, 0);
  b.applyEffect(effect('atk', 1, { ...temporary, id: 'hidden' }));
  b.removeEffect('hidden', 'player');
  b.removeEffect('weak', 'player');
  assert.equal(b.state.player.atk, 4);
});

test('effective luck, enemy attack, negative DEF, and immediate and periodic Ignore DEF', () => {
  const b = plain();
  b.applyEffect(effect('lck', 6, temporary));
  b.applyEffect(effect('lck', 2, { ...temporary, target: 'opponent' }));
  assert.equal(b.slotDistribution.effectiveLuck, 4);
  assert.equal(b.slotDistribution.entries[0].weight, 340);
  b.applyEffect(effect('atk', 2, { ...temporary, target: 'opponent' }));
  b.applyEffect(effect('def', -1, temporary));
  assert.equal(b.escapePenalty.hpLoss, 9);
  assert.equal(play(b, ['DMG', 'ATK', 'ENV']).effects[0].hpChange, -5);
  assert.equal(b.applyEffect(effect('currentHp', -2))[0].change, -3);
  assert.equal(b.applyEffect(effect('currentHp', -2, { ignoreDef: true }))[0].change, -2);
  b.updatePlayer({ def: 10 });
  b.applyEffect(effect('currentHp', -5, tick));
  b.applyEffect(effect('currentHp', -5, { ...tick, id: 'pierce', ignoreDef: true }));
  assert.deepEqual(play(b).overTime.map((f) => f.events[0].change), [-1, -5]);
  assert.equal(b.state.player.currentHp, 4);
});

test('actual resource deltas are capped and reversed independently, without applying DEF on reversal', () => {
  const b = plain();
  b.updatePlayer({ currentHp: 18, def: 30, xp: 9, bld: 1 });
  b.applyEffect(effect('currentHp', 5, { ...tick, ...temporary }));
  b.applyEffect(effect('xp', 2, { ...tick, ...temporary }));
  b.applyEffect(effect('bld', -4, { ...tick, ...temporary }));
  play(b);
  play(b);
  assert.deepEqual(active(b).map((e) => e.accumulated), [2, 4, -1]);
  assert.equal(b.state.player.level, 2);
  b.applyEffect(effect('xp', 3, { id: 'gain' }));
  b.removeEffect('test.bld', 'player');
  assert.equal(b.state.player.bld, 1);
  play(b);
  assert.deepEqual(active(b), []);
  assert.equal(b.state.player.xp, 12);
  assert.equal(b.state.player.currentHp, 18);
  b.applyEffect(effect('bld', Number.MAX_SAFE_INTEGER));
  assert.equal(b.state.player.bld, Number.MAX_SAFE_INTEGER);
});

test('all final ticks run before expiration. Restoration and periodic healing can avert defeat', () => {
  const b = plain();
  b.applyEffect(effect('def', -2, { ...temporary, duration: 1 }));
  b.applyEffect(effect('currentHp', -2, { ...tick, ...temporary, duration: 1 }));
  b.updatePlayer({ currentHp: 3 });
  const result = play(b);
  assert.deepEqual(result.overTime.flatMap((f) => f.events.map((e) => [e.kind, e.change])),
    [['tick', -3], ['expire', 2], ['expire', 3]]);
  assert.equal(b.state.status, 'ongoing');
  b.applyEffect(effect('currentHp', 2, tick));
  play(b, 'DMG');
  assert.equal(b.state.player.currentHp, 2);
  assert.equal(b.state.status, 'ongoing');
});

test('per-turn DEF accumulates, restores on expiry, and infinite changes last only this battle', () => {
  const b = plain();
  b.applyEffect(effect('def', -1, { ...tick, ...temporary }));
  const curse = effect('def', -2, { ...tick, id: 'curse', infinite: true });
  b.applyEffect(curse);
  play(b);
  assert.equal(b.state.player.def, -3);
  b.applyEffect(curse);
  play(b);
  assert.equal(b.state.player.def, -6);
  play(b);
  assert.equal(b.state.player.def, -6);
  assert.equal(active(b).length, 1);
  assert.equal(active(b)[0].remaining, Infinity);
  b.removeEffect('curse', 'player');
  assert.equal(b.state.player.def, -6);
  b.restart({ keepStats: true });
  assert.equal(b.state.player.def, 0);
});

test('cemetery hits both through armor once per group. DEF lasts three subsequent spins', () => {
  const b = createTestBattle();
  b.updatePlayer({ def: 30 });
  const env = play(b);
  assert.equal(env.applications.length, 1);
  assert.deepEqual(hp(b), [8, 8]);
  assert.deepEqual(active(b).map((e) => e.remaining), [3, 3]);
  assert.deepEqual([b.state.player.def, b.state.opponent.def], [29, -1]);
  play(b, 'STUN');
  assert.equal(play(b, ['POWER_ATK', 'XP', 'BLD']).effects[0].hpChange, -4);
  assert.equal(active(b)[0].remaining, 1);
  play(b, 'BLD');
  assert.deepEqual([b.state.player.def, b.state.opponent.def], [30, 0]);
  assert.deepEqual(active(b), []);
  assert.equal(env.applications[0].state.activeEffects[0].remaining, 3);
});

test('Wager gives two independent direct hits, five turns of a single DEF penalty, one history entry', () => {
  const b = createTestBattle();
  b.updatePlayer({ bld: 10 });
  b.activate('wager');
  const result = play(b);
  assert.deepEqual(result.applications.map(({ state }) => [state.player.currentHp, state.opponent.currentHp]),
    [[8, 8], [6, 6]]);
  assert.deepEqual(active(b).map((e) => [e.value, e.remaining]), [[-1, 5], [-1, 5]]);
  assert.equal(b.history.length, 1);
  assert.equal(b.escapePenalty.hpLoss, 5);
});

test('Frenzy resolves attacks before applying separate cemetery groups, no combo scaling', () => {
  const b = createTestBattle();
  b.updatePlayer({ bld: 60 });
  b.activate('frenzy');
  const result = play(b, ['ENV', 'ATK', 'ENV']);
  assert.deepEqual(result.applications.map((f) => f.group), [0, 2]);
  assert.equal(result.effects[1].hpChange, -2);
  assert.deepEqual(hp(b), [6, 4]);
  assert.equal(active(b)[0].remaining, 5);
  b.activate('frenzy');
  assert.equal(play(b).applications.length, 1);
  assert.deepEqual(hp(b), [4, 2]);
  assert.equal(active(b)[0].remaining, 7);
  assert.equal(b.state.player.def, -1);
});

for (const length of [1, 2, 3]) {
  test('miasma ×' + length + ' ticks once now and twice later, through armor and Stun', () => {
    const b = createTestBattle();
    b.updatePlayer({ def: 99 });
    const first = play(b, Array.from({ length: 3 }, (_, i) => i < length ? 'ENEMY_ABILITY' : 'DMG'));
    assert.equal(first.applications[0].state.player.currentHp, 10);
    assert.equal(first.overTime[0].events[0].hpChange, -2);
    assert.equal(b.state.player.currentHp, 8);
    assert.equal(active(b)[0].remaining, 2);
    play(b, 'STUN');
    assert.equal(active(b)[0].remaining, 1);
    play(b, 'XP');
    assert.deepEqual(active(b), []);
    assert.equal(b.state.player.currentHp, 4);
    assert.equal(b.history.length, 3);
  });
}

test('reapplying miasma before one tick extends the original damage, including Wager and Frenzy', () => {
  const b = createTestBattle();
  b.updatePlayer({ bld: 50 });
  b.activate('frenzy');
  b.activate('wager');
  const result = play(b, 'ENEMY_ABILITY');
  assert.equal(result.applications.length, 2);
  assert.equal(result.applications[1].state.activeEffects[0].remaining, 5);
  assert.equal(active(b)[0].remaining, 4);
  assert.equal(b.state.player.currentHp, 8);
  play(b, 'ENEMY_ABILITY');
  assert.equal(active(b)[0].remaining, 5);
  assert.equal(b.state.player.currentHp, 6);
});

test('optional combo scaling changes damage per tick. Wager doubles executions only', () => {
  const { player, opponent } = testCombatants;
  for (const [count, frenzy, damage] of [[1, false, 2], [2, false, 3], [3, false, 4], [3, true, 6]]) {
    const b = new CombatSystem({ ...player, bld: 50 }, {
      ...opponent, secondaryAbility: { ...opponent.secondaryAbility, scaleWithCombo: true },
    });
    if (frenzy) b.activate('frenzy');
    b.activate('wager');
    play(b, Array.from({ length: 3 }, (_, i) => i < count ? 'ENEMY_ABILITY' : 'ATK'));
    assert.equal(active(b)[0].remaining, 4);
    assert.equal(b.state.player.currentHp, 10 - damage);
  }
});

test('Reroll cancels pending effects. No action can advance time again during playback', () => {
  const b = createTestBattle();
  b.updatePlayer({ bld: 50 });
  play(b, 'ENEMY_ABILITY');
  b.startSpin(['ENV', 'ENV', 'ENV']);
  b.reelStopped(2);
  b.reroll(['STUN', 'STUN', 'STUN']);
  assert.equal(active(b)[0].remaining, 2);
  assert.deepEqual(hp(b), [8, 10]);
  b.reelStopped(3);
  b.acceptSpin();
  b.beginOverTime();
  assert.equal(b.turn.phase, 'overTime');
  assert.equal(b.startSpin(['XP', 'XP', 'XP']), false);
  assert.equal(b.activate('wager'), false);
  assert.equal(b.escape(), null);
  assert.equal(b.acceptSpin(), null);
  assert.equal(b.applyEffect(effect('xp', 2)), null);
  assert.equal(b.removeEffect('dummy.miasma', 'player'), null);
  assert.deepEqual(hp(b), [6, 10]);
  assert.equal(active(b)[0].remaining, 1);
  assert.equal(b.history.length, 2);
});

for (const end of ['victory', 'defeat', 'escape', 'restart', 'keep']) {
  test('clears modifiers at ' + end + ' without reverting resources or carrying curses forward', () => {
    const b = plain();
    b.updatePlayer({ def: 1 });
    b.applyEffect(effect('def', -2, { target: 'both' }));
    b.applyEffect(effect('xp', 12, { ...temporary }));
    b.applyEffect(effect('bld', -10, { ...temporary }));
    b.applyEffect(effect('currentHp', -2, { ...temporary, ignoreDef: true }));
    b.applyEffect(effect('atk', 1, { ...tick, infinite: true }));
    if (end === 'escape') b.escape();
    else if (end === 'victory' || end === 'defeat') {
      b.updateOpponent({ currentHp: 1 });
      if (end === 'defeat') b.applyEffect(effect('currentHp', -100, { ...tick, id: 'kill' }));
      play(b, 'ATK');
    } else b.restart({ keepStats: end === 'keep' });
    assert.equal(b.state.status, ['keep', 'restart'].includes(end) ? 'ongoing' : end);
    assert.deepEqual(active(b), []);
    assert.equal(b.state.player.def, end === 'restart' ? 0 : 1);
    assert.equal(b.state.player.atk, 4);
    assert.equal(b.state.opponent.def, 0);
    assert.equal(b.state.player.xp, end === 'restart' ? 0 : 12);
    assert.equal(b.state.player.bld, end === 'restart' ? 50 : end === 'escape' ? 36 : 40);
    assert.equal(b.state.player.currentHp, { victory: 18, defeat: 0, escape: 13, keep: 20, restart: 20 }[end]);
  });
}

test('spent duration leaves non-restoring stat changes in battle only, and immediate damage can end it', () => {
  const b = plain();
  b.applyEffect(effect('atk', 2, { ...tick, duration: 2, target: 'opponent' }));
  play(b);
  play(b);
  assert.equal(active(b).length, 0);
  assert.equal(b.state.opponent.atk, 6);
  assert.equal(b.state.baseStats.opponent.atk, 2);
  assert.equal(b.applyEffect(effect('currentHp', -99))[0].hpChange, -20);
  assert.equal(b.state.status, 'defeat');
  assert.equal(b.state.opponent.atk, 2);
  assert.equal(b.applyEffect(effect('xp', 1)), null);
});

test('each cemetery execution records actual damage for both targets before the final outcome', () => {
  const b = createTestBattle();
  b.updatePlayer({ currentHp: 1, def: 15, bld: 10 });
  b.updateOpponent({ currentHp: 3, def: 30 });
  b.activate('wager');
  const result = play(b);
  assert.deepEqual(result.applications.map(({ events }) =>
    events.filter((e) => e.effect.attribute === 'currentHp').map((e) => e.hpChange)), [[-1, -2], [0, -1]]);
  assert.equal(result.status, 'defeat');
  assert.deepEqual(active(b), []);
  assert.deepEqual([b.state.player.def, b.state.opponent.def], [15, 30]);
});
