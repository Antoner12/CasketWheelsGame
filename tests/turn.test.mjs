import assert from 'node:assert/strict';
import test from 'node:test';
import { CombatSystem } from '../src/combat/combat-system.ts';
import { resolveSpin } from '../src/combat/spin-rules.ts';
import { createTestBattle, testCombatants } from './library.mjs';

const attack = ['ATK', 'ATK', 'ATK'];
const stun = ['CASKET', 'CASKET', 'DMG'];
const blood = ['BLD', 'BLD', 'BLD'];

function funded(bld = 100) {
  const battle = createTestBattle();
  battle.updatePlayer({ bld });
  return battle;
}

function stop(battle) {
  battle.reelStopped(2);
  battle.reelStopped(3);
}

function play(battle, symbols) {
  assert.ok(battle.startSpin(symbols));
  stop(battle);
  const result = battle.acceptSpin();
  assert.ok(result);
  battle.completeTurn();
  battle.prepareTurn();
  return result;
}

test('multiplies groups, not physical reel counts, in all four modes', () => {
  for (const [wager, frenzy, multipliers] of [
    [false, false, [1, 2, 3]], [true, false, [2, 4, 6]],
    [false, true, [1, 3, 5]], [true, true, [2, 6, 10]],
  ]) {
    for (const length of [1, 2, 3]) {
      const symbols = attack.map((symbol, i) => i < length ? symbol : 'DMG');
      const groups = resolveSpin(symbols, { wager, frenzy });
      assert.deepEqual(groups[0], { action: 'ATK', reelCount: length, multiplier: multipliers[length - 1] });
      assert.equal(groups.length, frenzy && length < 3 ? 2 : 1);
      if (groups.length === 2) {
        assert.deepEqual(groups[1], { action: 'DMG', reelCount: 3 - length, multiplier: multipliers[2 - length] });
      }
    }
  }
});

for (const [first, second, cost] of [['wager', 'frenzy', 10], ['frenzy', 'wager', 30]]) {
  test(`${first} then ${second} costs 50 upfront, cannot be rebought, and resets after the turn`, () => {
    const battle = funded(49);
    assert.ok(battle.activate(first));
    assert.equal(battle.state.player.bld, 49 - cost);
    assert.equal(battle.activate(first), false);
    assert.deepEqual(battle.turn[second], { cost: 50 - cost, status: 'unaffordable' });
    assert.equal(battle.activate(second), false);
    battle.updatePlayer({ bld: 50 - cost });
    assert.ok(battle.activate(second));
    assert.equal(battle.state.player.bld, 0);
    assert.equal(battle.state.player.currentHp, 10);
    assert.equal(battle.activate(second), false);
    const result = play(battle, stun);
    assert.deepEqual(result.effects.map((effect) => effect.multiplier), [6, 2]);
    assert.equal(battle.state.stunSpinsRemaining, 6);
    assert.equal(battle.state.player.currentHp, 7);
    assert.deepEqual(battle.turn.wager, { cost: 10, status: 'unaffordable' });
    assert.deepEqual(battle.turn.frenzy, { cost: 30, status: 'unaffordable' });
    assert.equal(play(battle, blood).effects[0].bldGain, 30);
  });
}

test('Wager doubles before DEF for both sides, Stun, XP, blood, and boosted attack', () => {
  const battle = funded();
  battle.updatePlayer({ str: 4, currentHp: 20, def: 3, xp: 8 });
  battle.updateOpponent({ def: 3, maxHp: 50, currentHp: 50 });
  for (const [symbols, hpChange] of [[attack, -21], [['DMG', 'DMG', 'DMG'], -9]]) {
    assert.ok(battle.activate('wager'));
    assert.equal(play(battle, symbols).effects[0].hpChange, hpChange);
  }
  assert.ok(battle.activate('wager'));
  play(battle, stun);
  assert.equal(battle.state.stunSpinsRemaining, 4);
  assert.ok(battle.activate('wager'));
  assert.equal(play(battle, ['XP', 'XP', 'BLD']).effects[0].xpGain, 4);
  assert.equal(battle.state.player.level, 2);
  assert.ok(battle.activate('wager'));
  assert.equal(play(battle, blood).effects[0].bldGain, 60);
  assert.ok(battle.activate('wager'));
  assert.equal(play(battle, ['POWER_ATK', 'XP', 'BLD']).effects[0].hpChange, -7);
  assert.equal(battle.state.stunSpinsRemaining, 1);
});

test('Frenzy applies separated groups left to right with one history entry and one stun tick', () => {
  const battle = funded(90);
  battle.activate('frenzy');
  const mixed = play(battle, ['ATK', 'DMG', 'ATK']);
  assert.deepEqual(mixed.effects.map(({ state }) => [state.player.currentHp, state.opponent.currentHp]),
    [[10, 8], [9, 8], [9, 6]]);
  assert.ok(Object.isFrozen(mixed.effects) && mixed.effects.every(Object.isFrozen));
  battle.activate('frenzy');
  const stuns = play(battle, ['CASKET', 'ATK', 'CASKET']);
  assert.equal(battle.state.stunSpinsRemaining, 2);
  battle.activate('frenzy');
  const gains = play(battle, ['XP', 'BLD', 'XP']);
  assert.deepEqual(gains.effects.map(({ state }) => [state.player.xp, state.player.bld]),
    [[1, 0], [1, 10], [2, 10]]);
  assert.equal(battle.state.stunSpinsRemaining, 1);
  assert.deepEqual(battle.history, [mixed, stuns, gains]);
});

test('finishes all Frenzy groups before deciding the outcome, including a double knockout', () => {
  const battle = funded();
  battle.updateOpponent({ currentHp: 1 });
  battle.updatePlayer({ currentHp: 1 });
  battle.activate('frenzy');
  const result = play(battle, ['ATK', 'DMG', 'ATK']);
  assert.deepEqual(result.effects.map(({ hpChange }) => hpChange), [-1, -1, 0]);
  assert.equal(result.status, 'defeat');
  assert.equal(battle.state.opponent.currentHp, 0);
  assert.equal(battle.turn.phase, 'completed');
  assert.equal(battle.escape(), null);
  assert.equal(battle.activate('wager'), false);
});

test('only accepted groups create special effects, with Wager separate from combo strength', () => {
  const calls = [];
  const source = { name: 'Ability', icon: '*' };
  const battle = new CombatSystem(
    { id: 'p', name: 'P', str: 2, bld: 90 },
    { id: 'o', name: 'O', atk: 1, maxHp: 10, secondaryAbility: { ...source, effects: (state, multiplier) => {
      calls.push(['ability', state.player.currentHp, multiplier]);
      return [{ ...source, id: 'hp', target: 'player', attribute: 'currentHp', value: -1,
        frequency: 'once', stacks: 1, unit: 'turn', comboStacking: false, restacking: 'Duration' }];
    } } },
    { onEnvironmental: { ...source, effects: (state, multiplier) => {
      calls.push(['env', state.player.currentHp, multiplier]);
      return [];
    } } },
  );
  battle.activate('wager');
  battle.activate('frenzy');
  battle.startSpin(['ENV', 'ENV', 'ENV']);
  stop(battle);
  assert.ok(battle.reroll(['ENEMY_ABILITY', 'ENEMY_ABILITY', 'ENV']));
  assert.deepEqual(calls, []);
  stop(battle);
  battle.acceptSpin();
  assert.deepEqual(calls, [['ability', 10, 3], ['ability', 9, 3], ['env', 8, 1], ['env', 8, 1]]);
  assert.deepEqual(battle.history[0].applications.map(({ group }) => group), [0, 0, 1, 1]);
  assert.equal(battle.history.length, 1);
});

for (const [modifiers, prices] of [
  [[], [10, 20, 40, 80]],
  [['wager'], [20, 40, 80, 160]],
  [['frenzy'], [20, 40, 80, 160]],
  [['wager', 'frenzy'], [40, 80, 160, 320]],
  [['frenzy', 'wager'], [40, 80, 160, 320]],
]) {
  const mode = modifiers.join(' then ') || 'no modifiers';
  test(`charges the displayed Reroll price with ${mode} and resets after acceptance`, () => {
    const battle = funded(1000);
    for (const modifier of modifiers) assert.ok(battle.activate(modifier));
    assert.equal(battle.turn.reroll.cost, prices[0]);
    assert.ok(battle.startSpin(attack));
    for (const price of prices) {
      const balance = battle.state.player.bld;
      assert.equal(battle.turn.reroll.status, 'locked');
      battle.reelStopped(2);
      assert.deepEqual(battle.turn.reroll, { cost: price, status: 'available' });
      battle.reelStopped(3);
      assert.equal(battle.turn.rerollWindowMs, 750);
      assert.ok(battle.reroll(stun));
      assert.equal(battle.state.player.bld, balance - price);
    }
    stop(battle);
    assert.ok(battle.acceptSpin());
    assert.equal(battle.turn.reroll.cost, prices.at(-1) * 2);
    battle.completeTurn();
    assert.equal(battle.turn.reroll.cost, 10);
    assert.equal(battle.turn.rerollCount, 0);
  });
}

test('chooses the window using the remaining balance after modifiers and each Reroll', () => {
  for (const start of [89, 90]) {
    const battle = funded(start);
    battle.activate('frenzy');
    battle.activate('wager');
    battle.startSpin(attack);
    stop(battle);
    assert.equal(battle.turn.reroll.cost, 40);
    assert.equal(battle.turn.rerollWindowMs, start === 90 ? 750 : 500);
    assert.equal(battle.reroll(stun), start === 90);
    if (start === 90) stop(battle);
    assert.equal(battle.turn.rerollWindowMs, 500);
    assert.equal(battle.turn.reroll.status, 'unaffordable');
    assert.deepEqual(battle.acceptSpin().symbols, start === 90 ? stun : attack);
    assert.equal(battle.history.length, 1);
  }
});

test('Reroll opens at reel two, cancels after reel two or three and cannot race acceptance', () => {
  const battle = funded(650);
  play(battle, stun);
  battle.activate('wager');
  battle.activate('frenzy');
  assert.equal(battle.reroll(blood), false);
  assert.ok(battle.startSpin(blood));
  assert.equal(battle.turn.phase, 'spinning');
  assert.equal(battle.turn.rerollWindowMs, 750);
  for (const [i, price] of [40, 80, 160, 320].entries()) {
    assert.equal(battle.turn.rerollCount, i);
    assert.equal(battle.turn.reroll.status, 'locked');
    assert.equal(battle.reroll(blood), false);
    assert.equal(battle.startSpin(blood), false);
    assert.equal(battle.escape(), null);
    battle.reelStopped(2);
    assert.equal(battle.acceptSpin(), null);
    if (i % 2) battle.reelStopped(3);
    assert.deepEqual(battle.turn.reroll, { cost: price, status: 'available' });
    assert.equal(battle.activate('wager'), false);
    assert.ok(battle.reroll(i === 3 ? ['XP', 'XP', 'XP'] : blood));
    assert.equal(battle.acceptSpin(), null);
    assert.equal(battle.history.length, 1);
    assert.equal(battle.state.stunSpinsRemaining, 2);
    assert.equal(battle.turn.wager.status, 'active');
    assert.equal(battle.turn.frenzy.status, 'active');
  }
  assert.equal(battle.state.player.bld, 0);
  stop(battle);
  assert.equal(battle.turn.phase, 'awaiting');
  assert.deepEqual(battle.turn.reroll, { cost: 640, status: 'unaffordable' });
  assert.equal(battle.turn.rerollWindowMs, 500);
  assert.equal(battle.reroll(blood), false);
  const result = battle.acceptSpin();
  assert.equal(result.effects[0].xpGain, 10);
  assert.equal(battle.turn.phase, 'applying');
  assert.equal(battle.acceptSpin(), null);
  assert.equal(battle.reroll(blood), false);
  assert.equal(battle.history.length, 2);
  assert.equal(battle.state.stunSpinsRemaining, 1);
  battle.completeTurn();
  assert.equal(battle.turn.phase, 'completed');
  assert.equal(battle.turn.rerollCount, 0);
  assert.equal(battle.turn.reroll.cost, 10);
  battle.prepareTurn();
  assert.equal(battle.turn.phase, 'preparation');
});

test('modifiers and escape stay locked during all attempts and through effect playback', () => {
  const battle = funded();
  battle.startSpin(attack);
  for (const transition of [
    () => stop(battle), () => battle.reroll(stun), () => stop(battle),
    () => battle.acceptSpin(), () => battle.completeTurn(), () => battle.prepareTurn(),
  ]) {
    assert.equal(battle.activate('wager'), false);
    assert.equal(battle.activate('frenzy'), false);
    assert.equal(battle.escape(), null);
    transition();
  }
  assert.equal(battle.state.player.bld, 90);
  assert.ok(battle.activate('frenzy'));
});

for (const keepStats of [true, false]) {
  test(`restart (keepStats=${keepStats}) discards pending rolls, costs and modifiers`, () => {
    const battle = funded();
    battle.activate('wager');
    battle.activate('frenzy');
    battle.startSpin(stun);
    stop(battle);
    assert.ok(battle.reroll(attack));
    stop(battle);
    battle.restart({ keepStats });
    assert.equal(battle.acceptSpin(), null);
    assert.equal(battle.turn.phase, 'preparation');
    assert.equal(battle.turn.rerollCount, 0);
    assert.equal(battle.state.player.bld, keepStats ? 10 : 0);
    assert.equal(battle.state.opponent.currentHp, 10);
    assert.deepEqual(battle.history, []);
    assert.deepEqual(play(battle, stun).effects.map((e) => e.multiplier), [2]);
  });
}

test('escape ignores both modifiers, applies DEF once and ends battle independently of spins', () => {
  const battle = funded();
  battle.updatePlayer({ def: 2 });
  battle.updateOpponent({ atk: 3 });
  play(battle, stun);
  battle.activate('wager');
  battle.activate('frenzy');
  assert.deepEqual(battle.escapePenalty, { hpLoss: 4, bldLoss: 6 });
  assert.deepEqual(battle.escape(), { hpLoss: 4, bldLoss: 6 });
  assert.equal(battle.state.status, 'escape');
  assert.equal(battle.state.player.currentHp, 6);
  assert.equal(battle.state.player.bld, 44);
  assert.equal(battle.state.stunSpinsRemaining, 0);
  assert.equal(battle.history.length, 1);
  battle.completeTurn();
  battle.prepareTurn();
  assert.equal(battle.turn.canStart, false);
  assert.equal(battle.startSpin(attack), false);
  assert.equal(battle.escape(), null);
  battle.restart({ keepStats: true });
  assert.equal(battle.turn.canStart, true);
  assert.equal(battle.state.player.bld, 44);
});

test('escape always leaves at least 1 HP, drains at most the available blood and works without blood', () => {
  for (const [currentHp, def, bld, hpLoss, bldLoss] of [[2, 0, 3, 1, 3], [1, 0, 0, 0, 0], [5, 99, 0, 1, 0]]) {
    const battle = funded(bld);
    battle.updatePlayer({ currentHp, def });
    assert.deepEqual(battle.escape(), { hpLoss, bldLoss });
    assert.equal(battle.state.player.currentHp, currentHp - hpLoss);
    assert.equal(battle.state.player.bld, 0);
    assert.equal(battle.state.status, 'escape');
  }
});

test('uses encounter-specific costs, windows, blood yield and escape factors', () => {
  const p = { id: 'p', name: 'P', str: 2, bld: 20, casketAbility: testCombatants.player.casketAbility };
  const o = { id: 'o', name: 'O', maxHp: 10, atk: 2 };
  const battle = new CombatSystem(p, o, {}, {
    wagerCost: 2, frenzyCost: 3, combinationSurcharge: 4, rerollCost: 1, rerollFactor: 3,
    rerollWindowMs: 456, unaffordableRerollWindowMs: 123,
    escapeDamageMultiplier: 3, escapeBloodMultiplier: 4, bloodPerSymbol: 2,
  });
  assert.equal(battle.turn.rerollWindowMs, 456);
  battle.activate('wager');
  battle.activate('frenzy');
  assert.equal(battle.state.player.bld, 11);
  battle.startSpin(attack);
  stop(battle);
  assert.equal(battle.turn.reroll.cost, 9);
  assert.ok(battle.reroll(stun));
  assert.equal(battle.turn.reroll.cost, 27);
  assert.equal(battle.state.player.bld, 2);
  stop(battle);
  assert.equal(battle.turn.rerollWindowMs, 123);
  battle.acceptSpin();
  battle.completeTurn();
  battle.prepareTurn();
  assert.equal(play(battle, blood).effects[0].bldGain, 6);
  assert.deepEqual(battle.escape(), { hpLoss: 5, bldLoss: 8 });
  assert.throws(() => new CombatSystem(p, o, {}, { wagerCost: -1 }), RangeError);
});

test('keeps combatants fixed during a roll and accepts stat edits again after completion', () => {
  const battle = funded();
  battle.updatePlayer({ currentHp: 3 });
  const state = battle.state;
  battle.startSpin(attack);
  for (const transition of [() => stop(battle), () => battle.acceptSpin()]) {
    battle.updatePlayer({ bld: 0 });
    battle.restoreHealth('player');
    battle.updateOpponent({ currentHp: 0 });
    assert.equal(battle.state, state);
    transition();
  }
  assert.equal(battle.state.opponent.currentHp, 4);
  battle.completeTurn();
  battle.prepareTurn();
  battle.restoreHealth('player');
  assert.equal(battle.state.player.currentHp, 10);
});

test('reports only credited rewards at the integer limits allowed by the stat editor', () => {
  const battle = funded();
  play(battle, stun);
  battle.updatePlayer({ xp: Number.MAX_SAFE_INTEGER - 1, bld: Number.MAX_SAFE_INTEGER - 2 });
  assert.equal(play(battle, ['XP', 'XP', 'XP']).effects[0].xpGain, 1);
  assert.equal(play(battle, blood).effects[0].bldGain, 2);
  assert.equal(battle.state.player.bld, Number.MAX_SAFE_INTEGER);
  assert.equal(battle.state.player.xp, Number.MAX_SAFE_INTEGER);
});
