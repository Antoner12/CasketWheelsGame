import assert from 'node:assert/strict';
import test from 'node:test';
import { debugEffect } from '../src/ui/combat/debug-effect.ts';
import { CombatSystem } from '../src/combat/combat-system.ts';
import { magnitude, normalizeEffect, resolveTarget } from '../src/combat/over-time.ts';
import { createTestBattle, createUnshieldedElder, testCombatants } from './library.mjs';

function effect(attribute, value, options = {}) {
  return {
    id: 'test.' + attribute, name: 'Test', target: 'player', attribute, value,
    frequency: 'once', stacks: 3, unit: 'turn', comboStacking: true, restacking: 'Duration', ...options,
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
    { id: 'p', name: 'P', str: 4, bld: 50, casketAbility: testCombatants.player.casketAbility },
    { id: 'o', name: 'O', maxHp: 40, atk: 2 },
  );
}

const active = (battle) => battle.state.activeEffects;
const hp = (battle) => [battle.state.player.currentHp, battle.state.opponent.currentHp];
const tick = { frequency: 'everyUnit' };
const temporary = { restore: true };

test('normalizes instant, infinite and Ignore DEF options and rejects incompatible targets', () => {
  const once = normalizeEffect(effect('atk', -2, { infinite: true, ignoreDef: true }));
  assert.deepEqual([once.stacks, once.infinite, once.ignoreDef], [3, true, false]);
  assert.equal(normalizeEffect(effect('currentHp', 1, { ignoreDef: true })).ignoreDef, false);
  assert.equal(normalizeEffect(effect('def', -1, { ...tick, infinite: true, restore: true })).restore, true);
  for (const attr of ['str', 'xp', 'bld']) {
    assert.throws(() => plain().applyEffect(effect(attr, 1, { target: 'both' })), RangeError);
  }
  assert.throws(() => plain().applyEffect(effect('atk', 1.5)), RangeError);
  assert.throws(() => plain().applyEffect(effect('atk', 1, { ...tick, stacks: 0 })), RangeError);
});

test('one ID extends per target, independent IDs coexist and manual removal only restores its own delta', () => {
  const b = plain();
  const curse = effect('def', -1, { ...temporary, target: 'both' });
  b.applyEffect(curse);
  b.applyEffect({ ...curse, target: 'player' });
  b.applyEffect(curse);
  assert.deepEqual(active(b).map((e) => [e.target, e.stacks, e.accumulated]),
    [['player', 9, -1], ['opponent', 6, -1]]);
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

test('STR and max HP are unavailable to SMP, stat edits still change derived stats', () => {
  const b = plain();
  for (const key of ['str', 'maxHp']) assert.throws(() => b.applyEffect(effect(key, 1)), RangeError);
  b.applyEffect(effect('atk', 3, temporary));
  b.updatePlayer({ str: 6 });
  assert.equal(b.state.player.atk, 9);
  assert.equal(b.state.player.maxHp, 30);
  b.removeEffect('test.atk', 'player');
  assert.equal(b.state.player.atk, 6);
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
  assert.equal(b.slotDistribution.entries[0].weight, 440);
  b.applyEffect(effect('atk', 2, { ...temporary, target: 'opponent' }));
  b.applyEffect(effect('def', -1, temporary));
  assert.equal(b.escapePenalty.hpLoss, 9);
  assert.equal(play(b, ['DMG', 'ATK', 'ENV']).effects[0].hpChange, -5);
  assert.equal(b.applyEffect(effect('currentHp', -2))[0].change, -3);
  assert.equal(b.applyEffect(effect('currentHp', -2, { ignoreDef: true }))[0].change, -2);
  b.updatePlayer({ def: 10 });
  b.applyEffect(effect('currentHp', -5, tick));
  b.applyEffect(effect('currentHp', -5, { ...tick, id: 'pierce', ignoreDef: true }));
  assert.deepEqual(play(b).overTime.flatMap(f => f.events.filter(e => e.kind === 'tick').map(e => e.change)), [-1, -5]);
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
  b.applyEffect(effect('def', -2, { ...temporary, stacks: 1 }));
  b.applyEffect(effect('currentHp', -2, { ...tick, ...temporary, stacks: 1 }));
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
  assert.equal(active(b)[0].infiniteStacks, 6);
  b.removeEffect('curse', 'player');
  assert.equal(b.state.player.def, -6);
  b.restart({ keepStats: true });
  assert.equal(b.state.player.def, 0);
});

test('cemetery hits both through armor once per group without any debuffs', () => {
  const b = createTestBattle();
  b.updatePlayer({ def: 30 });
  b.updateOpponent({ def: 50 });
  const result = play(b);
  assert.equal(result.applications.length, 1);
  assert.deepEqual(hp(b), [8, 8]);
  assert.deepEqual([b.state.player.def, b.state.opponent.def], [30, 50]);
  assert.deepEqual(active(b), []);
});

test('Wager gives two independent direct hits and one history entry', () => {
  const b = createTestBattle();
  b.updatePlayer({ bld: 10 });
  b.activate('wager');
  const result = play(b);
  assert.deepEqual(result.applications.map(({ state }) => [state.player.currentHp, state.opponent.currentHp]),
    [[8, 8], [6, 6]]);
  assert.deepEqual(active(b), []);
  assert.equal(b.history.length, 1);
  assert.equal(b.escapePenalty.hpLoss, 3);
});

test('Frenzy resolves attacks before applying separate cemetery groups, no combo scaling', () => {
  const b = createTestBattle();
  b.updatePlayer({ bld: 60 });
  b.activate('frenzy');
  const result = play(b, ['ENV', 'ATK', 'ENV']);
  assert.deepEqual(result.applications.map((f) => f.group), [0, 2]);
  assert.equal(result.effects[1].hpChange, -2);
  assert.deepEqual(hp(b), [6, 4]);
  assert.deepEqual(active(b), []);
  b.activate('frenzy');
  assert.equal(play(b).applications.length, 1);
  assert.deepEqual(hp(b), [4, 2]);
  assert.deepEqual(active(b), []);
  assert.equal(b.state.player.def, 1);
});

test('miasma decays 6, 4, 2 and a second application adds to the unspent stack', () => {
  const b = createUnshieldedElder();
  const triple = play(b, 'ENEMY_ABILITY');
  assert.equal(triple.applications[0].state.player.currentHp, 500);
  assert.equal(triple.overTime[0].events[0].hpChange, -6);
  assert.equal(active(b)[0].stacks, 2);
  play(b, 'DMG');
  assert.equal(active(b)[0].stacks, 1);
  assert.equal(b.state.player.currentHp, 489);
  const added = play(b, ['ENEMY_ABILITY', 'ENEMY_ABILITY', 'ATK']);
  assert.equal(added.applications[0].events[0].effect.stacks, 3);
  assert.equal(b.state.player.currentHp, 483);
  play(b, 'CASKET');
  assert.equal(b.state.player.currentHp, 479);
  play(b, 'XP');
  assert.equal(b.state.player.currentHp, 477);
  assert.deepEqual(active(b), []);
});

test('Reroll cancels pending effects. No action can advance time again during playback', () => {
  const b = createUnshieldedElder();
  b.updatePlayer({ bld: 50 });
  play(b, 'ENEMY_ABILITY');
  b.startSpin(['ENV', 'ENV', 'ENV']);
  b.reelStopped(2);
  b.reroll(['CASKET', 'CASKET', 'CASKET']);
  assert.equal(active(b)[0].stacks, 2);
  assert.deepEqual(hp(b), [494, 10]);
  b.reelStopped(3);
  b.acceptSpin();
  b.beginOverTime();
  assert.equal(b.turn.phase, 'overTime');
  assert.equal(b.startSpin(['XP', 'XP', 'XP']), false);
  assert.equal(b.activate('wager'), false);
  assert.equal(b.escape(), null);
  assert.equal(b.acceptSpin(), null);
  assert.equal(b.applyEffect(effect('xp', 2)), null);
  assert.equal(b.removeEffect('GraveMiasm:0', 'player'), null);
  assert.deepEqual(hp(b), [490, 10]);
  assert.equal(active(b)[0].stacks, 1);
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
  b.applyEffect(effect('atk', 2, { ...tick, stacks: 2, target: 'opponent' }));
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

test('Duration changes only lifetime, combo can be disabled even with multiple base stacks', () => {
  for (const [comboStacking, count] of [[false, 2], [true, 6]]) {
    const b = new CombatSystem({ id: 'p', name: 'P', str: 3 }, {
      id: 'o', name: 'O', maxHp: 10, atk: 2,
      secondaryAbility: {
        name: 'guard', icon: '#',
        effects: () => [effect('atk', 2, { ...temporary, comboStacking, stacks: 2 })],
      },
    });
    play(b, 'ENEMY_ABILITY');
    assert.equal(active(b)[0].stacks, count);
    for (let i = 0; i < count; i++) {
      assert.equal(b.state.player.atk, 5);
      play(b);
    }
    assert.equal(b.state.player.atk, 3);
    assert.deepEqual(active(b), []);
  }
});

const scales = { restacking: 'Duration+Magnitude' };

test('infinite miasma stacks keep ticking, reapplication increases magnitude, only finite stacks decay', () => {
  const b = createUnshieldedElder();
  const poison = effect('currentHp', -2, { ...tick, ...scales, infinite: true, ignoreDef: true, stacks: 2 });
  b.applyEffect(poison);
  const hits = [];
  function step() {
    const hp = b.state.player.currentHp;
    play(b, b.slotMode === 'stun' ? 'XP' : 'CASKET');
    hits.push(hp - b.state.player.currentHp);
  }
  step();
  step();
  b.applyEffect({ ...poison, stacks: 1 });
  step();
  b.applyEffect({ ...poison, infinite: false });
  assert.equal(active(b).length, 1);
  assert.equal(magnitude(active(b)[0]), -10);
  step();
  step();
  step();
  assert.deepEqual(hits, [4, 4, 6, 10, 8, 6]);
  assert.deepEqual(active(b).map(e => [e.stacks, e.infiniteStacks]), [[3, 3]]);
  b.removeEffect(poison.id, 'player');
  step();
  assert.equal(hits.at(-1), 0);
});

test('DEF is applied once to a whole stack and independently per named periodic effect', () => {
  const b = plain();
  b.updatePlayer({ def: 3 });
  b.applyEffect(effect('currentHp', -2, { ...tick, ...scales }));
  b.applyEffect(effect('currentHp', -1, { ...tick, ...scales, id: 'other', name: 'Other' }));
  assert.equal(active(b).length, 2);
  play(b);
  assert.equal(b.state.player.currentHp, 16);
  play(b);
  assert.equal(b.state.player.currentHp, 14);
});

test('mixed Once modifiers reproject independently and restore even with infinite stacks', () => {
  const b = plain();
  const guard = effect('def', 1, { ...temporary, ...scales, stacks: 2 });
  b.applyEffect(guard);
  b.applyEffect({ ...guard, infinite: true, stacks: 1 });
  b.applyEffect({ ...guard, id: 'other', value: -2 });
  assert.equal(b.state.player.def, -1);
  play(b);
  assert.equal(b.state.player.def, 0);
  play(b);
  assert.equal(b.state.player.def, 1);
  play(b);
  assert.equal(b.state.player.def, 1);
  b.removeEffect(guard.id, 'player');
  assert.equal(b.state.player.def, 0);
});

test('each attack group spends only its owner’s stack, including within a single Frenzy', () => {
  const b = plain();
  b.applyEffect(effect('atk', 1, { ...temporary, ...scales, unit: 'attack', target: 'both' }));
  b.activate('frenzy');
  const mixed = play(b, ['ATK', 'DMG', 'ATK']);
  assert.deepEqual(mixed.effects.map(e => e.hpChange), [-7, -5, -6]);
  assert.deepEqual(active(b).map(e => [e.target, e.stacks]), [['player', 1], ['opponent', 2]]);
  assert.equal(play(b, 'ATK').effects[0].hpChange, -15);
  assert.equal(b.state.player.atk, 4);
  assert.deepEqual(active(b).map(e => e.stacks), [2]);
});

test('Duration attack buff spans three own attacks, regardless of spins, periodic HP loss or combo', () => {
  const b = plain();
  b.updateOpponent({ maxHp: 200, currentHp: 200 });
  b.applyEffect(effect('atk', 1, { ...temporary, unit: 'attack' }));
  b.applyEffect(effect('currentHp', -1, { ...tick, ignoreDef: true }));
  play(b, 'DMG');
  play(b);
  assert.equal(active(b)[0].stacks, 3);
  assert.equal(play(b, 'ATK').effects[0].hpChange, -15);
  play(b, 'CASKET');
  play(b, 'XP');
  assert.equal(active(b)[0].stacks, 2);
  assert.equal(play(b, 'POWER_ATK').effects[0].hpChange, -18);
  assert.equal(play(b, 'POWER_ATK').effects[0].hpChange, -18);
  assert.equal(play(b, 'ATK').effects[0].hpChange, -12);
  assert.deepEqual(active(b), []);
});

test('attack ticks use the pre-decrement count after each own hit. Reroll, ENV and other clocks spend none', () => {
  const b = plain();
  b.applyEffect(effect('xp', 2, { ...tick, ...scales, unit: 'attack' }));
  b.startSpin(['ATK', 'ATK', 'ATK']);
  b.reelStopped(2);
  assert.ok(b.reroll(['ENV', 'ENV', 'ENV']));
  b.reelStopped(3);
  b.acceptSpin();
  b.completeTurn();
  b.prepareTurn();
  assert.equal(b.state.player.xp, 0);
  assert.equal(active(b)[0].stacks, 3);
  b.activate('frenzy');
  const spin = play(b, ['ATK', 'DMG', 'ATK']);
  assert.deepEqual(spin.effects.map(e => e.state.player.xp), [0, 6, 6]);
  assert.equal(b.state.player.xp, 10);
  assert.equal(active(b)[0].stacks, 1);
});

test('an ability cannot retroactively count an attack from its own Frenzy spin', () => {
  const b = new CombatSystem({ id: 'p', name: 'P', str: 3, bld: 50 }, {
    id: 'o', name: 'O', maxHp: 50, atk: 2,
    secondaryAbility: {
      name: 'trap', icon: '*',
      effects: () => [effect('xp', 1, { ...tick, unit: 'attack', stacks: 1 })],
    },
  });
  b.activate('frenzy');
  play(b, ['ENEMY_ABILITY', 'ATK', 'ATK']);
  assert.equal(b.state.player.xp, 0);
  assert.equal(active(b)[0].stacks, 1);
  play(b, 'ATK');
  assert.equal(b.state.player.xp, 1);
  assert.deepEqual(active(b), []);
});

test('Self, Opponent and Both resolve from either caster', () => {
  for (const [caster, other] of [['player', 'opponent'], ['opponent', 'player']]) {
    assert.equal(resolveTarget(caster, 'self'), caster);
    assert.equal(resolveTarget(caster, 'opponent'), other);
    assert.equal(resolveTarget(caster, 'both'), 'both');
  }
});

test('debugger groups mixed stacks of a named effect but keeps two names on HP independent', () => {
  const b = plain();
  const recipe = effect('currentHp', -1, { ...scales, ...tick, name: 'Порез', stacks: 1 });
  const first = debugEffect(recipe);
  b.applyEffect(first);
  b.applyEffect(debugEffect({ ...recipe, infinite: true, stacks: 2 }));
  b.applyEffect(debugEffect({ ...recipe, name: 'Ожог' }));
  assert.deepEqual(active(b).map(e => [e.name, e.stacks, e.infiniteStacks]), [['Порез', 3, 2], ['Ожог', 1, 0]]);
  b.removeEffect(first.id, 'player');
  assert.equal(active(b)[0].name, 'Ожог');
  play(b);
  assert.equal(b.state.player.currentHp, 19);
});

test('debugger enemy Self heal happens only once and leaves no status or pending tick', () => {
  const b = plain();
  b.updateOpponent({ currentHp: 10 });
  const heal = debugEffect(effect('currentHp', 2, {
    name: 'Лечение', target: resolveTarget('opponent', 'self'), comboStacking: false, restacking: 'Duration', stacks: 1,
  }));
  assert.equal(b.applyEffect(heal)[0].hpChange, 2);
  assert.deepEqual(active(b), []);
  play(b);
  assert.deepEqual(hp(b), [20, 12]);
});
