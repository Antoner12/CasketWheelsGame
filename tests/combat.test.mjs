import assert from 'node:assert/strict';
import test from 'node:test';
import { CombatSystem } from '../src/combat/combat-system.ts';
import { createOpponent, createPlayer, spendStatPoint } from '../src/combat/entity.ts';
import { forceSpin } from '../src/combat/forced-spin.ts';
import { getSlotDistribution, spin } from '../src/combat/slots.ts';
import { resolveSpin } from '../src/combat/spin-rules.ts';
import { symbolsByMode } from '../src/combat/symbols.ts';
import { createTestBattle } from './library.mjs';

function applySpin(battle, symbols) {
  if (!battle.startSpin(symbols)) return null;
  battle.reelStopped(2);
  battle.reelStopped(3);
  const result = battle.acceptSpin();
  battle.completeTurn();
  battle.prepareTurn();
  return result;
}

function forced(battle, symbol, multiplier = 3) {
  return applySpin(battle, forceSpin(symbolsByMode[battle.slotMode], symbol, multiplier));
}

test('starts a new test encounter with the prescribed stats and resources', () => {
  const battle = createTestBattle();
  assert.deepEqual(battle.state, {
    player: {
      inventory: { armor: null, weapon: null, charm: null, attack: null, survival: null, misc: null },
      shld: 0, shieldSerial: 0, shieldChunks: [], id: 'Scel1', name: 'Скелет', str: 2, lck: 1, def: 1, atk: 2, maxHp: 10, currentHp: 10,
      xp: 0, bld: 0, level: 1, availableStatPoints: 0, spentStatPoints: 0,
    },
    opponent: {
      shld: 0, shieldSerial: 0, shieldChunks: [], id: 'Dummy', name: 'Дамми Враг', instrumentalName: 'Дамми Врагом',
      maxHp: 10, currentHp: 10, atk: 2, lck: 1, def: 0,
    },
    activeEffects: [],
    bonuses: { player: {}, opponent: {} },
    baseStats: {
      player: { str: 2, lck: 1, atk: 2, def: 1, maxHp: 10 },
      opponent: { lck: 1, atk: 2, def: 0, maxHp: 10 },
    },
    impacts: { player: { Cancel: 0, Reflection: 0, Echo: 0, IgnoreDef: 0, Piercing: 0, AbiSwap: 0, Unkillable: 0 }, opponent: { Cancel: 0, Reflection: 0, Echo: 0, IgnoreDef: 0, Piercing: 0, AbiSwap: 0, Unkillable: 0 } },
    equipment: { atk: 0, def: 0, lck: 0 }, itemUsedInStun: false,
    stunQueue: [],
    stunSpinsRemaining: 0,
    status: 'ongoing',
  });

  forced(battle, 'ATK');
  assert.equal(createTestBattle().state.opponent.currentHp, 10);
});

test('derives ATK and max HP from STR, preserving and clamping current HP', () => {
  const battle = createTestBattle();
  battle.updatePlayer({ str: 4, currentHp: 9 });
  assert.equal(battle.state.player.atk, 4);
  assert.equal(battle.state.player.maxHp, 20);
  assert.equal(battle.state.player.currentHp, 9);
  battle.updatePlayer({ str: 1 });
  assert.equal(battle.state.player.atk, 1);
  assert.equal(battle.state.player.maxHp, 5);
  assert.equal(battle.state.player.currentHp, 5);

  battle.updateOpponent({ atk: 7, maxHp: 30, currentHp: 100 });
  assert.equal(battle.state.opponent.atk, 7);
  assert.equal(battle.state.opponent.maxHp, 30);
  assert.equal(battle.state.opponent.currentHp, 30);
  assert.equal('str' in battle.state.opponent, false);
});

test('earns and spends one stat point per 10 XP across STR, LCK and DEF', () => {
  const before = createPlayer({ id: 'player', name: 'Player', str: 2, xp: 9 });
  assert.equal(before.level, 1);
  assert.equal(spendStatPoint(before, 'str'), null);

  let player = createPlayer({ ...before, xp: 30 });
  assert.equal(player.level, 4);
  assert.equal(player.availableStatPoints, 3);

  for (const stat of ['lck', 'def', 'str']) player = spendStatPoint(player, stat);
  assert.deepEqual([player.str, player.lck, player.def], [3, 1, 1]);
  assert.deepEqual([player.atk, player.maxHp, player.currentHp], [3, 15, 15]);
  assert.equal(player.availableStatPoints, 0);
  assert.equal(spendStatPoint(player, 'def'), null);
  assert.equal(createPlayer({ ...player, xp: 5 }).availableStatPoints, 0);
  assert.equal(createPlayer({ ...player, xp: 40 }).availableStatPoints, 1);
});

for (const [effectiveLuck, weights] of [
  [-99, [150, 25, 650, 75, 50]],
  [-10, [300, 25, 500, 75, 50]],
  [-6, [340, 25, 460, 75, 50]],
  [-1, [390, 45, 410, 55, 50]],
  [0, [400, 50, 400, 50, 50]],
  [1, [410, 55, 390, 45, 50]],
  [6, [460, 75, 340, 25, 50]],
  [10, [500, 75, 300, 25, 50]],
  [99, [650, 75, 150, 25, 50]],
]) {
  test(`redistributes Normal slot weights at Effective LCK ${effectiveLuck}`, () => {
    const distribution = getSlotDistribution('normal', 150 + effectiveLuck, 150);
    assert.equal(distribution.effectiveLuck, effectiveLuck);
    assert.equal(distribution.totalWeight, 950);
    assert.deepEqual(distribution.entries.map(({ weight }) => weight), weights);
    assert.deepEqual(distribution.entries.map(({ probability }) => probability), weights.map((weight) => weight / 950));
  });
}

test('uses the location weight and immediately updates when either LCK changes', () => {
  const battle = new CombatSystem(
    { id: 'p', name: 'Player', str: 2 },
    { id: 'o', name: 'Enemy', atk: 2, maxHp: 10 },
    { environmentalWeight: 80 },
  );
  battle.updatePlayer({ lck: 6 });
  battle.updateOpponent({ lck: 2 });
  assert.equal(battle.slotDistribution.effectiveLuck, 4);
  assert.equal(battle.slotDistribution.totalWeight, 980);
  assert.deepEqual(battle.slotDistribution.entries.map(({ weight }) => weight), [440, 70, 360, 30, 80]);
});

test('draws three independent reels using weighted interval boundaries', () => {
  const distribution = getSlotDistribution('normal', 0, 0);
  for (const [sample, symbol] of [
    [0, 'ATK'], [400 / 950 - Number.EPSILON, 'ATK'], [400 / 950, 'CASKET'],
    [450 / 950, 'DMG'], [850 / 950, 'ENEMY_ABILITY'], [900 / 950, 'ENV'],
    [1 - Number.EPSILON, 'ENV'],
  ]) {
    assert.deepEqual(spin(distribution, () => sample), [symbol, symbol, symbol]);
  }

  const samples = [0.1, 0.44, 0.96];
  let draws = 0;
  assert.deepEqual(spin(distribution, () => samples[draws++]), ['ATK', 'CASKET', 'ENV']);
  assert.equal(draws, 3);
  assert.throws(() => spin(distribution, () => 1), RangeError);
});

test('Stun symbols are independent, equally likely and unaffected by LCK', () => {
  const normalLuck = getSlotDistribution('stun', 0, 0);
  const extremeLuck = getSlotDistribution('stun', 999, -999, 300);
  assert.equal(extremeLuck.totalWeight, 100);
  assert.deepEqual(extremeLuck.entries, normalLuck.entries);
  assert.deepEqual(extremeLuck.entries.map(({ probability }) => probability), [0.25, 0.25, 0.25, 0.25]);
  const samples = [0, 0.25, 0.5];
  assert.deepEqual(spin(extremeLuck, () => samples.shift()), ['XP', 'BLD', 'POWER_ATK']);
});

test('counts only the uninterrupted prefix and builds every forced multiplier', () => {
  assert.deepEqual(resolveSpin(['ATK', 'DMG', 'ATK']), [{ action: 'ATK', reelCount: 1, multiplier: 1 }]);
  assert.deepEqual(resolveSpin(['ATK', 'ATK', 'DMG']), [{ action: 'ATK', reelCount: 2, multiplier: 2 }]);
  assert.deepEqual(resolveSpin(['ENV', 'ATK', 'ATK']), [{ action: 'ENV', reelCount: 1, multiplier: 1 }]);

  for (const symbols of Object.values(symbolsByMode)) {
    for (const action of symbols) {
      for (const multiplier of [1, 2, 3]) {
        const roll = forceSpin(symbols, action, multiplier);
        assert.equal(roll.length, 3);
        assert.ok(roll.every((symbol) => symbols.includes(symbol)));
        assert.deepEqual(resolveSpin(roll), [{ action, reelCount: multiplier, multiplier }]);
      }
    }
  }
  assert.throws(() => forceSpin(symbolsByMode.normal, 'XP', 1), RangeError);
});

test('applies ATK × multiplier minus DEF once in either direction, at least one damage', () => {
  const battle = new CombatSystem(
    { id: 'p', name: 'Player', str: 5, def: 4 },
    { id: 'o', name: 'Enemy', atk: 4, maxHp: 30, def: 3 },
  );
  assert.equal(forced(battle, 'ATK').effects[0].hpChange, -12);
  assert.equal(forced(battle, 'DMG').effects[0].hpChange, -8);
  battle.updateOpponent({ def: 99 });
  battle.updatePlayer({ def: 99 });
  assert.equal(forced(battle, 'ATK').effects[0].hpChange, -1);
  assert.equal(forced(battle, 'DMG').effects[0].hpChange, -1);
  assert.equal(battle.state.player.currentHp, 16);
  assert.equal(battle.state.opponent.currentHp, 17);
});

for (const duration of [1, 2, 3]) {
  test(`Stun ×${duration} lasts through precisely ${duration} subsequent spin(s)`, () => {
    const battle = createTestBattle();
    assert.equal(forced(battle, 'CASKET', duration).effects[0].multiplier, duration);
    assert.equal(battle.state.stunSpinsRemaining, duration);
    assert.equal(battle.slotMode, 'stun');
    assert.throws(() => applySpin(battle, ['ATK', 'ATK', 'ATK']), RangeError);
    assert.equal(battle.state.stunSpinsRemaining, duration);

    for (let remaining = duration - 1; remaining >= 0; remaining -= 1) {
      assert.equal(forced(battle, 'XP', 1).effects[0].xpGain, 1);
      assert.equal(battle.state.stunSpinsRemaining, remaining);
      assert.equal(battle.slotMode, remaining ? 'stun' : 'normal');
    }
    assert.throws(() => applySpin(battle, ['XP', 'XP', 'XP']), RangeError);
    assert.equal(battle.state.player.xp, duration);
  });
}

test('uses Stun multipliers for XP, BLD and boosted ATK', () => {
  const battle = createTestBattle();
  battle.updatePlayer({ xp: 9 });
  battle.updateOpponent({ def: 1 });
  forced(battle, 'CASKET');
  assert.equal(forced(battle, 'XP').effects[0].xpGain, 3);
  assert.equal(battle.state.player.xp, 12);
  assert.equal(battle.state.player.level, 2);
  assert.equal(battle.state.player.availableStatPoints, 1);
  assert.equal(forced(battle, 'BLD').effects[0].bldGain, 30);
  assert.equal(battle.state.player.bld, 30);
  assert.equal(forced(battle, 'POWER_ATK').effects[0].hpChange, -8);
  assert.equal(battle.state.opponent.currentHp, 2);
  assert.equal(battle.slotMode, 'normal');
});

test('encounters without special sources keep inert symbols in the spin history', () => {
  const battle = new CombatSystem(
    { id: 'p', name: 'Player', str: 2 },
    { id: 'o', name: 'Enemy', atk: 2, maxHp: 10 },
  );
  const original = battle.state;
  const enemy = forced(battle, 'ENEMY_ABILITY', 2);
  const environment = forced(battle, 'ENV', 3);
  assert.deepEqual(battle.state, original);
  assert.deepEqual(battle.history, [enemy, environment]);
  assert.deepEqual(battle.history.map(({ effects: [{ action, multiplier }] }) => [action, multiplier]), [
    ['ENEMY_ABILITY', 2], ['ENV', 3],
  ]);
});

test('enemy and location sources can interpret a combo independently', () => {
  const calls = [];
  const source = { name: 'Custom', icon: '*' };
  const hp = { ...source, id: 'health', target: 'player', attribute: 'currentHp', frequency: 'once', stacks: 1, unit: 'turn', comboStacking: false, restacking: 'Duration' };
  const battle = new CombatSystem(
    { id: 'p', name: 'Player', str: 2 },
    {
      id: 'o', name: 'Enemy', atk: 2, maxHp: 10,
      secondaryAbility: { ...source, effects: (state, multiplier) => {
        calls.push(['enemy', state.player.id, multiplier]);
        return [{ ...hp, value: -1 }];
      } },
    },
    {
      onEnvironmental: { ...source, effects: (state, multiplier) => {
        calls.push(['env', state.opponent.id, multiplier]);
        return [{ ...hp, value: multiplier * 2 }];
      } },
    },
  );

  assert.equal(forced(battle, 'ENEMY_ABILITY', 2).applications[0].events[0].hpChange, -1);
  assert.equal(forced(battle, 'ENV', 3).applications[0].events[0].hpChange, 1);
  assert.equal(battle.state.player.currentHp, 10);
  assert.deepEqual(calls, [['enemy', 'p', 2], ['env', 'o', 3]]);
});

for (const [symbol, role, status] of [
  ['ATK', 'opponent', 'victory'],
  ['DMG', 'player', 'defeat'],
]) {
  test(`reports ${status}, clamps overkill and locks the combat until restart`, () => {
    const battle = createTestBattle();
    assert.equal(forced(battle, symbol).effects[0].hpChange, symbol === 'DMG' ? -5 : -6);
    const finalTurn = forced(battle, symbol);
    assert.equal(finalTurn.effects[0].hpChange, symbol === 'DMG' ? -5 : -4);
    assert.equal(finalTurn.status, status);
    assert.equal(battle.state[role].currentHp, 0);

    const finishedHistory = battle.history;
    assert.equal(forced(battle, symbol), null);
    battle.restoreHealth(role);
    assert.equal(battle.state[role].currentHp, 10);
    assert.equal(battle.state.status, status);
    assert.equal(forced(battle, symbol), null);
    assert.equal(battle.history, finishedHistory);

    battle.restart();
    assert.equal(battle.state.status, 'ongoing');
    assert.equal(battle.state.player.currentHp, 10);
    assert.equal(battle.state.opponent.currentHp, 10);
    assert.deepEqual(battle.history, []);
  });
}

test('restores either participant independently and limits history to three snapshots', () => {
  const battle = createTestBattle();
  const original = battle.state;
  forced(battle, 'ENV');
  const damage = forced(battle, 'DMG', 2);
  const roll = ['ATK', 'ATK', 'ENV'];
  const attack = applySpin(battle, roll);
  roll[0] = 'CASKET';
  const event = forced(battle, 'ENEMY_ABILITY', 1);
  assert.deepEqual(attack.symbols, ['ATK', 'ATK', 'ENV']);
  assert.equal(original.opponent.currentHp, 10);
  assert.ok(Object.isFrozen(battle.history));
  assert.ok(Object.isFrozen(attack.symbols));
  assert.deepEqual(battle.history, [damage, attack, event]);

  assert.equal(battle.restoreHealth('opponent'), 6);
  assert.equal(battle.state.opponent.currentHp, 10);
  assert.equal(battle.state.player.currentHp, 3);
  assert.equal(battle.restoreHealth('player'), 7);
  assert.equal(battle.restoreHealth('player'), 0);
  assert.equal(battle.state.player.currentHp, 10);
  assert.deepEqual(battle.history, [damage, attack, event]);
});

test('restart restores initial statistics, resources, HP, Stun and history', () => {
  const battle = createTestBattle();
  const original = battle.state;
  battle.updatePlayer({ str: 5, currentHp: 3, lck: 100, def: 3, xp: 11, bld: 7 });
  battle.updateOpponent({ maxHp: 20, currentHp: 12, atk: 8, lck: 5, def: 4 });
  forced(battle, 'CASKET');
  forced(battle, 'BLD');
  assert.equal(battle.slotMode, 'stun');
  battle.restart();
  assert.deepEqual(battle.state, original);
  assert.equal(battle.slotMode, 'normal');
  assert.deepEqual(battle.history, []);
  assert.equal(battle.slotDistribution.effectiveLuck, 0);
});

test('restart with current stats refills HP and clears battle effects and history', () => {
  const battle = createTestBattle();
  const original = battle.state;
  battle.updatePlayer({ str: 3, def: 1, lck: 4, currentHp: 6, xp: 9, bld: 40 });
  battle.updateOpponent({ maxHp: 17, atk: 5, lck: 2, def: 2, currentHp: 3 });
  forced(battle, 'CASKET');
  forced(battle, 'XP', 3);
  battle.updatePlayer({ currentHp: 0 });
  assert.equal(battle.state.status, 'defeat');
  assert.equal(battle.state.stunSpinsRemaining, 2);
  const { player, opponent, baseStats } = battle.state;

  battle.restart({ keepStats: true });
  assert.deepEqual(battle.state, {
    baseStats, activeEffects: [], bonuses: { player: {}, opponent: {} },
    player: { ...player, currentHp: 15 },
    opponent: { ...opponent, currentHp: 17 },
    impacts: { player: { Cancel: 0, Reflection: 0, Echo: 0, IgnoreDef: 0, Piercing: 0, AbiSwap: 0, Unkillable: 0 }, opponent: { Cancel: 0, Reflection: 0, Echo: 0, IgnoreDef: 0, Piercing: 0, AbiSwap: 0, Unkillable: 0 } },
    equipment: { atk: 0, def: 0, lck: 0 }, itemUsedInStun: false,
    stunQueue: [],
    stunSpinsRemaining: 0,
    status: 'ongoing',
  });
  assert.equal(battle.slotMode, 'normal');
  assert.equal(battle.slotDistribution.effectiveLuck, 2);
  assert.deepEqual(battle.history, []);
  assert.equal(forced(battle, 'ATK', 1).effects[0].hpChange, -1);

  battle.restart();
  assert.deepEqual(battle.state, original);
});

test('enemies without a localized instrumental name fall back to their display name', () => {
  const opponent = createOpponent({ id: 'o', name: 'Dummy', atk: 2, maxHp: 10 });
  assert.equal(opponent.instrumentalName, 'Dummy');
});

test('normalizes initial HP and detects a defeat caused by setting HP to zero', () => {
  const player = { id: 'p', name: 'Player', str: 2, currentHp: 4 };
  const battle = new CombatSystem(player, { id: 'o', name: 'Enemy', atk: 1, maxHp: 20, currentHp: 22 });
  player.currentHp = 10;
  assert.equal(battle.state.opponent.currentHp, 20);
  assert.equal(battle.state.player.currentHp, 4);
  battle.updatePlayer({ currentHp: -5 });
  assert.equal(battle.state.player.currentHp, 0);
  assert.equal(battle.state.status, 'defeat');
  battle.restart();
  assert.equal(battle.state.player.currentHp, 4);
  assert.equal(battle.state.status, 'ongoing');
});

test('rejects invalid stats, environmental weight and duplicate IDs', () => {
  assert.throws(() => createPlayer({ id: 'a', name: 'A', str: 0 }), RangeError);
  assert.throws(() => createPlayer({ id: 'a', name: 'A', str: 2, currentHp: NaN }), RangeError);
  assert.throws(() => createOpponent({ id: 'a', name: 'A', atk: 3, maxHp: 0 }), RangeError);
  const player = { id: 'a', name: 'A', str: 2 };
  const opponent = { id: 'a', name: 'B', atk: 3, maxHp: 10 };
  assert.throws(() => new CombatSystem(player, opponent), /unique IDs/);
  assert.throws(() => new CombatSystem(player, { ...opponent, id: 'b' }, { environmentalWeight: -1 }), RangeError);
});

for (const [id, stats, bonus] of [
  ['Old_casket', [2, 1, 1], 1],
  ['Fancy_Casket', [4, 3, 3], 3],
  ['Luxury_Casket', [7, 6, 5], 5],
]) {
  test(id + ' adds its stats and scales only stun rewards and bonus damage', () => {
    const b = createTestBattle('Scel1', 'StrDummy', id);
    const p = b.state.player;
    assert.deepEqual([p.str, p.def, p.lck], stats);
    assert.deepEqual([p.atk, p.currentHp, p.maxHp], [p.str, p.str * 5, p.str * 5]);
    // Use identical luck for every casket to isolate the multiplier from equipment.
    b.updatePlayer({ lck: 5 });
    b.updateOpponent({ def: 2 });
    assert.equal(forced(b, 'ATK', 1).effects[0].shieldChange, -2);
    const normal = getSlotDistribution('normal', 5, 5);
    assert.deepEqual(b.slotDistribution, normal);
    forced(b, 'CASKET', 3);
    assert.equal(b.state.stunSpinsRemaining, 3);
    assert.deepEqual(b.slotDistribution, getSlotDistribution('stun', 5, 5));
    assert.equal(forced(b, 'XP', 1).effects[0].xpGain, bonus);
    assert.equal(forced(b, 'BLD', 2).effects[0].bldGain, 20 * bonus);
    assert.equal(forced(b, 'POWER_ATK', 3).effects[0].hpChange, -((p.atk + bonus) * 3 - 2));
    assert.equal(b.state.player.atk, p.atk);
    assert.deepEqual(b.state.stunQueue, []);
    assert.deepEqual(b.slotDistribution, normal);
    forced(b, 'CASKET', 1);
    assert.equal(b.state.stunSpinsRemaining, 1);
    assert.equal(forced(b, 'BLD', 1).effects[0].bldGain, 10 * bonus);
    assert.equal(b.slotMode, 'normal');
  });
}

test('Luxury stun survives reroll, scales all Frenzy groups and spends just one spin', () => {
  const b = createTestBattle('Scel1', 'StrDummy', 'Luxury_Casket');
  b.updatePlayer({ bld: 100 });
  assert.equal(forced(b, 'ATK', 1).effects[0].shieldChange, -2);
  forced(b, 'CASKET', 2);
  b.toggleDebugModifier('frenzy');
  assert.ok(b.startSpin(['BLD', 'BLD', 'BLD']));
  b.reelStopped(2);
  assert.ok(b.reroll(['XP', 'BLD', 'POWER_ATK']));
  b.reelStopped(3);
  const { effects } = b.acceptSpin();
  assert.equal(effects[0].xpGain, 5);
  assert.equal(effects[1].bldGain, 50);
  assert.equal(effects[2].hpChange, -2);
  assert.equal(b.state.stunSpinsRemaining, 1);
  b.completeTurn();
  b.prepareTurn();
  b.toggleDebugModifier('wager');
  assert.equal(forced(b, 'XP', 1).effects[0].xpGain, 10);
  assert.equal(b.state.player.xp, 15);
  assert.equal(b.state.player.availableStatPoints, 1);
  assert.equal(b.slotMode, 'normal');
});

test('StunHeal always occupies the fourth quarter, regardless of HP, and is absent outside stun', () => {
  const b = createTestBattle();
  assert.throws(() => b.startSpin(['StunHeal', 'ATK', 'ENV']), RangeError);
  forced(b, 'CASKET', 1);
  const full = b.slotDistribution;
  b.updatePlayer({ currentHp: 1 });
  assert.deepEqual(b.slotDistribution, full);
  const samples = [0.74999, 0.75, 0.99999];
  assert.deepEqual(spin(full, () => samples.shift()), ['POWER_ATK', 'StunHeal', 'StunHeal']);
});

for (const [mode, modifiers, multipliers] of [
  ['normal', [], [1, 2, 3]],
  ['Wager', ['wager'], [2, 4, 6]],
  ['Frenzy', ['frenzy'], [1, 3, 5]],
  ['Wager + Frenzy', ['wager', 'frenzy'], [2, 6, 10]],
]) {
  test('StunHeal scales HP or SHLD with reel count and casket bonus under ' + mode, () => {
    for (const [id, bonus] of [['Old_casket', 1], ['Fancy_Casket', 3], ['Luxury_Casket', 5]]) {
      for (const count of [1, 2, 3]) {
        for (const injured of [true, false]) {
          const b = createTestBattle('ElderScel', 'StrDummy', id);
          forced(b, 'CASKET', 1);
          if (injured) b.updatePlayer({ currentHp: 1 });
          const before = b.state.player;
          for (const key of modifiers) assert.ok(b.toggleDebugModifier(key));
          const hit = forced(b, 'StunHeal', count).effects[0];
          const amount = bonus * multipliers[count - 1];
          assert.equal(hit.targetId, before.id);
          assert.deepEqual([hit.hpChange, hit.shieldChange], injured ? [amount, 0] : [0, amount]);
          assert.equal(b.state.player.currentHp, before.currentHp + hit.hpChange);
          assert.equal(b.state.player.shld, before.shld + hit.shieldChange);
          if (!injured) assert.equal(b.state.player.shieldChunks.at(-1).source, 'Подлечиться');
          assert.equal(b.slotMode, 'normal');
        }
      }
    }
  });
}

test('StunHeal caps healing without overflow and checks health again for each Echo and Frenzy action', () => {
  const b = createTestBattle();
  forced(b, 'CASKET', 2);
  b.updatePlayer({ currentHp: 9 });
  b.grantSpecial({ mechanic: 'Echo' }, 'player', 1);
  b.toggleDebugModifier('frenzy');
  b.toggleDebugModifier('wager');
  const r = applySpin(b, ['StunHeal', 'BLD', 'StunHeal']);
  assert.deepEqual(r.effects.map(e => [e.hpChange, e.shieldChange, e.bldGain]),
    [[1, 0, 0], [0, 2, 0], [0, 0, 20], [0, 2, 0]]);
  assert.equal(b.state.stunSpinsRemaining, 1);
  assert.equal(b.state.player.shld, 4);
  assert.equal(b.history.length, 2);
});

test('reroll discards StunHeal, then Cancel blocks the next heal without consuming Echo', () => {
  const b = createTestBattle();
  b.updatePlayer({ bld: 50, currentHp: 4 });
  forced(b, 'CASKET', 2);
  assert.ok(b.startSpin(['StunHeal', 'StunHeal', 'StunHeal']));
  b.reelStopped(2);
  assert.ok(b.reroll(['XP', 'BLD', 'StunHeal']));
  b.reelStopped(3);
  assert.equal(b.acceptSpin().effects[0].action, 'XP');
  b.completeTurn();
  b.prepareTurn();
  assert.equal(b.state.player.currentHp, 4);
  assert.equal(b.state.stunSpinsRemaining, 1);
  b.grantSpecial({ mechanic: 'Cancel' }, 'player', 1);
  b.grantSpecial({ mechanic: 'Echo' }, 'player', 1);
  assert.ok(forced(b, 'StunHeal').effects[0].cancelled);
  assert.equal(b.state.player.currentHp, 4);
  assert.equal(b.state.impacts.player.Echo, 1);
});
