import test from 'node:test';
import assert from 'node:assert/strict';
import { CombatSystem } from '../src/combat/combat-system.ts';
import { emptyImpacts, impactKinds } from '../src/combat/impacts.ts';
import { resolveAbility } from '../src/content/ability.ts';
import { loadLibrary } from '../src/content/library.ts';
import { files, library } from './library.mjs';

const card = (id, role = 'player') => resolveAbility(library, id, role);
function battle(player = {}, enemy = {}) {
  return new CombatSystem(
    { id: 'hero', name: 'Hero', str: 10, casketAbility: card('Stun_1'), ...player },
    { id: 'enemy', name: 'Enemy', maxHp: 200, def: 3, atk: 6, secondaryAbility: card('LifeStrike', 'opponent'), ...enemy },
    { onEnvironmental: resolveAbility(library, 'Zombies') });
}
function play(b, symbols, ...mods) {
  for (const mod of mods) assert.ok(b.toggleDebugModifier(mod));
  assert.ok(b.startSpin(typeof symbols === 'string' ? [symbols, symbols, symbols] : symbols));
  b.reelStopped(2);
  b.reelStopped(3);
  const result = b.acceptSpin();
  b.completeTurn();
  b.prepareTurn();
  return result;
}
const one = ['ATK', 'ENV', 'ENV'];
const grant = (b, id, target = 'player', count = 1) => assert.ok(b.grantSpecial(card(id), target, count));
function smp(id, attribute, value, options = {}) {
  return { id, name: id, target: 'player', attribute, value, frequency: 'once', unit: 'turn',
    stacks: 1, comboStacking: false, restacking: 'Duration', ...options };
}

test('Wager gives one M=10 execution with independent combo flags per statement', () => {
  const effects = [true, false].map(comboStacking => smp(String(comboStacking), 'lck', 1,
    { restore: true, comboStacking, restacking: 'Duration+Magnitude' }));
  const b = battle({}, { secondaryAbility: { name: 'Mixed', icon: '*', effects: () => effects } });
  const result = play(b, 'ENEMY_ABILITY', 'wager', 'frenzy');
  assert.equal(result.effects[0].multiplier, 10);
  assert.equal(result.applications.length, 1);
  assert.deepEqual(b.state.activeEffects.map(e => e.stacks), [10, 1]);
  assert.equal(b.state.player.lck, 11);
});

test('Echo repeats M=6, checking attack buffs and DEF again, with only one turn tick', () => {
  const b = battle();
  grant(b, 'Echo', 'player', 2);
  b.castAbility(card('AtkBoost'));
  b.applyEffect(smp('income', 'bld', 1, { frequency: 'everyUnit', stacks: 2 }));
  const r = play(b, 'ATK', 'wager');
  assert.deepEqual(r.effects.map(e => [e.echoed, e.multiplier, e.hpChange]), [[false, 6, -69], [true, 6, -57]]);
  assert.equal(b.state.impacts.player.Echo, 1);
  assert.equal(b.state.player.bld, 1);
  assert.equal(b.history.length, 1);
});

test('Frenzy spends Echo in group order and does not advance stun or turn clocks twice', () => {
  const b = battle();
  grant(b, 'Stun_1', 'opponent', 2);
  grant(b, 'Echo', 'player', 2);
  const r = play(b, ['XP', 'BLD', 'XP'], 'frenzy');
  assert.deepEqual(r.effects.map(e => e.action), ['XP', 'XP', 'BLD', 'BLD', 'XP']);
  assert.deepEqual([b.state.player.xp, b.state.player.bld, b.state.stunSpinsRemaining], [3, 20, 1]);
  assert.equal(b.state.impacts.player.Echo, 0);
});

test('Cancel and Environmental leave Echo and both attack modifiers for the next eligible action', () => {
  const b = battle();
  for (const id of ['Cancel', 'Echo', 'IgnoreDef', 'Piercing']) grant(b, id);
  grant(b, 'Echo', 'opponent');
  const r = play(b, ['ATK', 'ENV', 'ATK'], 'frenzy');
  assert.equal(r.applications.length, 1);
  assert.deepEqual(r.effects.map(e => [e.cancelled, e.echoed, e.hpChange]),
    [[true, false, 0], [false, false, 0], [false, false, -10], [false, true, -7]]);
  assert.equal(b.state.impacts.opponent.Echo, 1);
  assert.deepEqual(b.state.impacts.player, emptyImpacts.player);
});

test('enemy Echo repeats non-combo LifeStrike in the SMP phase and only one healing tick follows', () => {
  const b = battle({}, { currentHp: 100 });
  grant(b, 'Echo', 'opponent');
  grant(b, 'Piercing', 'opponent');
  grant(b, 'IgnoreDef', 'opponent');
  b.castAbility(card('GhostShld'));
  const r = play(b, 'ENEMY_ABILITY', 'wager');
  assert.deepEqual(r.applications.map(f => [f.group, f.events[0].hpChange, f.events[0].shieldChange]),
    [[0, 0, -3], [1, -3, 0]]);
  assert.equal(b.state.opponent.currentHp, 103);
  assert.equal(b.state.activeEffects[0].stacks, 3);
  assert.equal(b.state.impacts.opponent.IgnoreDef, 1);
  assert.equal(b.state.impacts.opponent.Piercing, 1);
});

test('new Echo cannot echo itself, and an existing Echo only repeats it once', () => {
  const b = battle({ characterAbility: card('Echo') });
  assert.equal(play(b, 'ABI').effects.length, 1);
  assert.equal(b.state.impacts.player.Echo, 3);
  assert.equal(play(b, 'ABI', 'wager').effects.length, 2);
  assert.equal(b.state.impacts.player.Echo, 14);
  assert.equal(play(b, one).effects.length, 2);
  assert.equal(b.state.impacts.player.Echo, 13);
});

test('Echo from the first group can repeat a later group in that same Frenzy', () => {
  const b = battle({ characterAbility: card('Echo') });
  const r = play(b, ['ABI', 'CASKET', 'ATK'], 'frenzy');
  assert.deepEqual(r.effects.map(e => e.action), ['ABI', 'CASKET', 'CASKET', 'ATK']);
  assert.equal(b.state.stunSpinsRemaining, 2);
  assert.equal(b.state.impacts.player.Echo, 0);
});

for (const [ids, shield, damage, left] of [
  [['IgnoreDef'], 0, 10, 0], [['IgnoreDef'], 3, 0, 0], [['Piercing'], 3, 7, 3],
  [['Piercing'], 0, 7, 0], [['Piercing', 'IgnoreDef'], 3, 10, 3],
]) {
  test(ids.join(' + ') + ' against ' + shield + ' SHLD', () => {
    const b = battle();
    if (shield) b.castAbility(card('GhostShld', 'opponent'));
    for (const id of ids) grant(b, id);
    const r = play(b, one);
    assert.deepEqual([r.effects[0].hpChange, b.state.opponent.shld], [damage ? -damage : 0, left]);
    assert.deepEqual(b.state.impacts.player, emptyImpacts.player);
  });
}

test('Echo requires another Piercing and IgnoreDef even for a powered attack', () => {
  const b = battle();
  b.castAbility(card('GhostShld', 'opponent'));
  grant(b, 'Stun_1', 'opponent');
  for (const id of ['Echo', 'Piercing', 'IgnoreDef']) grant(b, id);
  const r = play(b, ['POWER_ATK', 'XP', 'XP']);
  assert.deepEqual(r.effects.map(e => [e.hpChange, e.shieldChange]), [[-11, 0], [0, -3]]);
  assert.equal(b.slotMode, 'normal');
});

test('enemy attack expends both even against zero DEF and no shield', () => {
  const b = battle();
  for (const id of ['Piercing', 'IgnoreDef']) grant(b, id, 'opponent');
  assert.equal(play(b, ['DMG', 'ENV', 'ENV']).effects[0].hpChange, -6);
  assert.deepEqual(b.state.impacts.opponent, emptyImpacts.opponent);
});

test('Reflection strips bypasses before damage, even on a double bounce', () => {
  for (const shield of [true, false]) {
    const b = battle({ def: 2 });
    if (shield) b.castAbility(card('GhostShld'));
    for (const id of ['IgnoreDef', 'Piercing']) grant(b, id);
    grant(b, 'Reflection', 'opponent');
    const hit = play(b, one).effects[0];
    assert.deepEqual([hit.hpChange, hit.shieldChange], shield ? [0, -3] : [-8, 0]);
    assert.deepEqual(b.state.impacts, emptyImpacts);
    for (const id of ['IgnoreDef', 'Piercing', 'Reflection']) grant(b, id);
    grant(b, 'Reflection', 'opponent');
    assert.equal(play(b, one).effects[0].hpChange, -7);
  }
});

test('Ignore_SHLD is opt-in and independent of Ignore_DEF for instant, periodic and reflected damage', () => {
  const data = structuredClone(files);
  const effect = data['abilities/GraveMiasm.json'].Effects[0];
  effect.Ignore_SHLD = 'true';
  assert.throws(() => loadLibrary(data), /Ignore_SHLD/);
  effect.Ignore_SHLD = true;
  const b = battle({ def: 2 });
  b.castAbility(card('GhostShld'));
  b.applyEffect(smp('hit', 'currentHp', -5, { ignoreShld: true, restore: true }));
  assert.deepEqual([b.state.player.currentHp, b.state.player.shld], [47, 3]);
  b.removeEffect('hit', 'player');
  assert.equal(b.state.player.currentHp, 50);
  b.castAbility(resolveAbility(loadLibrary(data), 'GraveMiasm', 'opponent'), 2);
  grant(b, 'Piercing', 'opponent');
  play(b, one);
  assert.deepEqual([b.state.player.currentHp, b.state.player.shld], [46, 3]);
  b.castAbility(card('GhostShld', 'opponent'));
  grant(b, 'Reflection');
  play(b, 'CASKET');
  assert.equal(b.state.impacts.opponent.Piercing, 1);
  assert.deepEqual([b.state.opponent.currentHp, b.state.opponent.shld], [193, 1]);
});

for (const caster of ['player', 'opponent']) {
  for (const id of ['Cleanse', 'SelfCleanse']) {
    test(id + ' from ' + caster + ' removes only target statuses, restores modifiers and clears stun on enemy only', () => {
      const b = battle({ def: 10, characterAbility: card('GhostShld') }, { def: 15 });
      const target = id === 'SelfCleanse' ? caster : caster === 'player' ? 'opponent' : 'player';
      const other = target === 'player' ? 'opponent' : 'player';
      b.applyEffectSet([
        smp('base', 'lck', 7, { target: 'both' }),
        smp('plus', 'def', 5, { target: 'both', infinite: true, restore: true }),
        smp('minus', 'lck', -3, { target: 'both', restore: true }),
        smp('dot', 'currentHp', -1, { target: 'both', frequency: 'everyUnit', infinite: true }),
      ]);
      for (const kind of impactKinds) {
        grant(b, kind, 'player', 2);
        grant(b, kind, 'opponent', 2);
      }
      grant(b, 'Stun_3', 'opponent', 4);
      const before = b.state;
      const ability = card(id, caster);
      assert.equal(ability.scaleWithCombo, false);
      assert.equal(b.grantSpecial(ability, target, 1), false);
      const events = b.castAbility(ability, 3);
      assert.equal(events.length, 3);
      assert.deepEqual(b.state.impacts[target], emptyImpacts[target]);
      assert.deepEqual(b.state.impacts[other], before.impacts[other]);
      assert.deepEqual(b.state[other], before[other]);
      assert.deepEqual(b.state.activeEffects.map(e => e.target), [other, other, other]);
      assert.equal(b.state[target].def, before.baseStats[target].def);
      assert.equal(b.state[target].lck, 7);
      assert.deepEqual(b.state[target].shieldChunks, before[target].shieldChunks);
      assert.equal(b.state.stunSpinsRemaining, target === 'opponent' ? 0 : 4);
      assert.equal(b.slotMode, target === 'opponent' ? 'normal' : 'stun');
    });
  }
}

test('Cleanse takes effect immediately between Frenzy groups, before Cancel and attack checks', () => {
  const b = battle({ characterAbility: card('Cleanse') });
  grant(b, 'Cancel', 'opponent');
  grant(b, 'Echo', 'opponent');
  const r = play(b, ['CASKET', 'ABI', 'DMG'], 'frenzy', 'wager');
  assert.equal(r.effects[1].cleanse.target, 'opponent');
  assert.deepEqual(r.effects.map(e => e.hpChange), [0, 0, -12]);
  assert.equal(b.slotMode, 'normal');
  assert.equal(b.state.activeEffects.length, 0);
});

test('enemy SelfCleanse can be cancelled or echoed without extra turns', () => {
  const b = battle({}, { secondaryAbility: card('SelfCleanse', 'opponent') });
  grant(b, 'Cancel', 'opponent');
  grant(b, 'Echo', 'opponent', 2);
  assert.ok(play(b, 'ENEMY_ABILITY').effects[0].cancelled);
  const r = play(b, 'ENEMY_ABILITY');
  assert.deepEqual(r.effects.map(e => [e.echoed, e.cleanse.kind]), [[false, 'SelfCleanse'], [true, 'SelfCleanse']]);
  assert.deepEqual(b.state.impacts, emptyImpacts);
});

test('cleanse stops future grants but preserves permanent, temporary and innate shield portions', () => {
  const b = battle({ def: 5 });
  b.applyEffectSet([
    smp('base', 'shld', 4),
    smp('temporary', 'shld', 2, { restore: true, stacks: 3, restacking: 'Duration+Magnitude' }),
    smp('regen', 'shld', 3, { frequency: 'everyUnit', restore: true, stacks: 4 }),
    smp('infinite', 'shld', 1, { frequency: 'everyUnit', infinite: true }),
  ]);
  play(b, one);
  assert.equal(b.state.player.shld, 13);
  b.castAbility(card('SelfCleanse'));
  assert.equal(b.state.player.shld, 13);
  assert.deepEqual(b.state.activeEffects, []);
  for (const left of [11, 9, 6, 6]) {
    play(b, one);
    assert.equal(b.state.player.shld, left);
  }
});

test('recasting after cleanse never extends old shield portions and attack clocks remain local', () => {
  const b = battle();
  const ward = smp('ward', 'shld', 9, { restore: true, unit: 'attack' });
  b.applyEffect(ward);
  b.castAbility(card('Cleanse', 'opponent'));
  b.applyEffect({ ...ward, stacks: 2 });
  play(b, ['DMG', 'ATK', 'ENV']);
  assert.equal(b.state.player.shld, 12);
  grant(b, 'Echo');
  const r = play(b, one);
  assert.equal(r.effects[1].state.player.shld, 3);
  assert.equal(b.state.player.shld, 0);
});

test('cleansing restores accumulated periodic changes once, leaving the permanent change intact', () => {
  const b = battle();
  b.applyEffectSet([
    smp('permanent', 'currentHp', -3),
    smp('curse', 'currentHp', -5, { restore: true, infinite: true, frequency: 'everyUnit' }),
  ]);
  play(b, one);
  play(b, one);
  assert.equal(b.state.player.currentHp, 37);
  b.castAbility(card('SelfCleanse'));
  b.castAbility(card('SelfCleanse'));
  assert.equal(b.state.player.currentHp, 47);
});

test('unused impacts clear on victory, defeat and escape', () => {
  for (const end of ['victory', 'defeat', 'escape']) {
    const b = battle();
    for (const kind of ['Echo', 'Piercing', 'IgnoreDef']) {
      grant(b, kind, 'player', 4);
      grant(b, kind, 'opponent', 4);
    }
    if (end === 'escape') b.escape();
    else {
      const win = end === 'victory';
      if (win) b.updateOpponent({ currentHp: 1 });
      else b.updatePlayer({ currentHp: 1 });
      play(b, win ? 'ATK' : 'DMG');
    }
    assert.equal(b.state.status, end);
    assert.deepEqual(b.state.impacts, emptyImpacts);
  }
});

test('fresh SMP cast after cleanse keeps its full duration despite reusing the same ID', () => {
  const b = battle({ characterAbility: card('SelfCleanse'), casketAbility: card('ScaryBark') });
  b.castAbility(card('ScaryBark'));
  const r = play(b, ['ABI', 'CASKET', 'ATK'], 'frenzy');
  assert.equal(r.effects[0].state.player.def, 0);
  assert.equal(b.state.player.def, 1);
  play(b, one);
  assert.equal(b.state.player.def, 0);
});

test('an empty ability slot cannot consume Echo', () => {
  const b = battle({ casketAbility: undefined }, { secondaryAbility: undefined });
  grant(b, 'Echo');
  grant(b, 'Echo', 'opponent');
  assert.equal(play(b, ['CASKET', 'ENEMY_ABILITY', 'ENV'], 'frenzy').effects.length, 3);
  assert.equal(b.state.impacts.player.Echo, 1);
  assert.equal(b.state.impacts.opponent.Echo, 1);
});
