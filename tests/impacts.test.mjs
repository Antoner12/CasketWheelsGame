import assert from 'node:assert/strict';
import test from 'node:test';
import { CombatSystem } from '../src/combat/combat-system.ts';
import { emptyImpacts } from '../src/combat/impacts.ts';
import { loadLibrary } from '../src/content/library.ts';
import { resolveAbility, testBattle } from '../src/encounters/test-battle.ts';
import { createTestBattle, files, library } from './library.mjs';

const ability = (id, caster = 'player') => resolveAbility(library, id, caster);
const grant = (b, id, role, count = 1) => assert.ok(b.grantSpecial(ability(id), role, count));
const hp = b => [b.state.player.currentHp, b.state.opponent.currentHp];

function play(b, symbols, ...mods) {
  for (const mod of mods) assert.ok(b.toggleDebugModifier(mod));
  assert.ok(b.startSpin(typeof symbols === 'string' ? [symbols, symbols, symbols] : symbols));
  b.reelStopped(2);
  b.reelStopped(3);
  const result = b.acceptSpin();
  b.beginOverTime();
  b.completeTurn();
  b.prepareTurn();
  return result;
}

test('1. Cancel blocks an entire enemy triple, consumes one and leaves no damage', () => {
  const b = createTestBattle();
  b.castAbility(ability('Cancel'));
  const [action] = play(b, 'DMG').effects;
  assert.equal(action.cancelled, true);
  assert.equal(action.multiplier, 3);
  assert.equal(action.targetId, null);
  assert.deepEqual(hp(b), [10, 10]);
  assert.equal(b.state.impacts.opponent.Cancel, 0);
  assert.equal(play(b, 'DMG').effects[0].hpChange, -5);
});

test('2. Frenzy spends Cancel per group and continues with subsequent attacks', () => {
  const b = createTestBattle();
  grant(b, 'Cancel', 'player');
  const result = play(b, ['ATK', 'DMG', 'ATK'], 'frenzy');
  assert.deepEqual(result.effects.map(a => a.cancelled), [true, false, false]);
  assert.deepEqual(hp(b), [9, 8]);
  assert.equal(b.history.length, 1);
});

test('3. Environmental does not consume Cancel on either side', () => {
  const b = createTestBattle();
  grant(b, 'Cancel', 'player', 3);
  grant(b, 'Cancel', 'opponent', 2);
  const before = b.state.impacts;
  assert.equal(play(b, 'ENV').applications.length, 1);
  assert.deepEqual(hp(b), [8, 8]);
  assert.deepEqual(b.state.impacts, before);
});

test('4. Zombies produce separate reflected and direct hits against the enemy', () => {
  const b = createTestBattle();
  grant(b, 'Reflection', 'player');
  const { events } = play(b, 'ENV').applications[0];
  assert.deepEqual(events.map(e => [e.effect.target, e.recipient, e.hpChange, e.reflections]), [
    ['player', 'opponent', -2, 1], ['opponent', 'opponent', -2, 0],
  ]);
  assert.deepEqual(hp(b), [10, 6]);
  assert.equal(b.state.impacts.player.Reflection, 0);
});

test('5. Three miasma stacks reflect as one raw six, lose Ignore DEF and stay on the original target', () => {
  const b = createTestBattle();
  b.updateOpponent({ def: 1 });
  grant(b, 'Reflection', 'player');
  const result = play(b, 'ENEMY_ABILITY');
  assert.equal(result.applications[0].state.impacts.player.Reflection, 1);
  assert.deepEqual(hp(b), [10, 5]);
  assert.deepEqual(b.state.activeEffects.map(e => [e.target, e.stacks]), [['player', 2]]);
  grant(b, 'Cancel', 'player');
  assert.ok(play(b, 'CASKET').effects[0].cancelled);
  assert.equal(b.state.stunSpinsRemaining, 0);
  assert.equal(b.state.player.currentHp, 6);
  assert.equal(b.state.activeEffects[0].stacks, 1);
});

test('6. One Reflection intercepts only the first of two different periodic effects', () => {
  const b = createTestBattle();
  const [dot] = ability('GraveMiasm', 'opponent').effects();
  b.applyEffectSet([dot, { ...dot, id: 'dot2', value: -3 }]);
  grant(b, 'Reflection', 'player');
  const ticks = play(b, 'CASKET').overTime.flatMap(f => f.events).filter(e => e.kind === 'tick');
  assert.deepEqual(ticks.map(e => [e.recipient, e.hpChange]), [['opponent', -2], ['player', -3]]);
  assert.deepEqual(hp(b), [7, 8]);
});

test('7. Successive reflections use one stack per interception before any defense', () => {
  for (const [a, d, left, right, count, damage] of [
    [1, 1, 0, 0, 2, [5, 10]],
    [2, 1, 0, 0, 3, [10, 4]],
    [4, 1, 2, 0, 3, [10, 4]],
    [1, 4, 0, 3, 2, [5, 10]],
    [1000000, 1000000, 0, 0, 2000000, [5, 10]],
  ]) {
    const b = createTestBattle();
    grant(b, 'Reflection', 'player', a);
    grant(b, 'Reflection', 'opponent', d);
    const [hit] = play(b, 'DMG').effects;
    assert.equal(hit.reflections, count);
    assert.deepEqual(hp(b), damage);
    assert.deepEqual([b.state.impacts.player.Reflection, b.state.impacts.opponent.Reflection], [left, right]);
  }
});

test('8. Victory, defeat, escape and both restarts clear unspent stacks', () => {
  for (const end of ['victory', 'defeat', 'escape', 'reset', 'keep']) {
    const b = createTestBattle();
    grant(b, 'Cancel', 'opponent', 3);
    grant(b, 'Reflection', 'player', 3);
    if (end === 'victory') {
      b.updateOpponent({ currentHp: 1 });
      play(b, 'ATK');
    } else if (end === 'defeat') b.updatePlayer({ currentHp: 0 });
    else if (end === 'escape') b.escape();
    else b.restart({ keepStats: end === 'keep' });
    assert.equal(b.state.status, ['keep', 'reset'].includes(end) ? 'ongoing' : end);
    assert.deepEqual(b.state.impacts, emptyImpacts);
  }
});

test('enemy and player special cards use caster-relative targets and stack by combo', () => {
  for (const id of ['Cancel', 'Reflection', 'IgnoreDef', 'Piercing']) {
    const cards = structuredClone(files);
    cards['enemies/Dummy.json'].Passive = null;
    cards['enemies/Dummy.json'].Ability = id;
    cards['characters/Scel1.json'].Ability = id;
    const { participants: { player, opponent } } = testBattle(loadLibrary(cards));
    for (const [symbol, caster, other] of [['ABI','player','opponent'], ['ENEMY_ABILITY','opponent','player']]) {
      const b = new CombatSystem(player, opponent);
      const target = id === 'Cancel' ? other : caster;
      play(b, symbol);
      assert.equal(b.state.impacts[target][id], 3);
      play(b, symbol, 'wager');
      assert.equal(b.state.impacts[target][id], 9);
    }
  }
});

test('a new Cancel takes effect within Frenzy, including against a deferred ability', () => {
  const b = createTestBattle();
  const c = new CombatSystem({ id: 'p', name: 'p', str: 2, characterAbility: ability('Cancel') },
    { id: 'e', name: 'e', atk: 2, maxHp: 10, secondaryAbility: ability('LifeStrike', 'opponent') });
  const result = play(c, ['ABI', 'ENEMY_ABILITY', 'DMG'], 'frenzy');
  assert.deepEqual(result.effects.map(e => e.cancelled), [false, true, false]);
  assert.equal(result.applications.length, 0);
  assert.deepEqual(hp(c), [8, 10]);
  grant(b, 'Cancel', 'opponent', 2);
  assert.equal(play(b, 'ENEMY_ABILITY', 'wager').applications.length, 0);
  assert.equal(b.state.impacts.opponent.Cancel, 1);
});

test('Reflection precedes both shields and ignores the original DEF on a direct attack', () => {
  const b = createTestBattle();
  for (const role of ['player', 'opponent']) b.castAbility(ability('GhostShld', role));
  b.updatePlayer({ def: 100 });
  grant(b, 'Reflection', 'player');
  const [hit] = play(b, 'DMG').effects;
  assert.equal(hit.targetId, b.state.opponent.id);
  assert.deepEqual([hit.shieldChange, hit.hpChange], [-3, 0]);
  assert.deepEqual([b.state.player.shld, b.state.opponent.shld], [3, 0]);
  assert.deepEqual(hp(b), [10, 10]);
});

test('cancelled player actions do not consume attack buffs or grant rewards', () => {
  const b = createTestBattle();
  b.castAbility(ability('AtkBoost'));
  b.castAbility(ability('Cancel', 'opponent'), 3);
  play(b, 'ATK');
  assert.equal(b.state.activeEffects[0].stacks, 1);
  assert.equal(b.grantSpecial(ability('Stun_3'), 'player', 1), false);
  grant(b, 'Stun_3', 'opponent', 2);
  play(b, 'XP');
  play(b, 'BLD');
  assert.equal(b.state.stunSpinsRemaining, 0);
  assert.deepEqual([b.state.player.xp, b.state.player.bld], [0, 0]);
  assert.equal(b.state.impacts.player.Cancel, 0);
});

test('direct special grants validate quantities and respect the spin lock', () => {
  const b = createTestBattle();
  for (const n of [0, -1, 1.1, NaN, Infinity]) assert.equal(b.grantSpecial(ability('Cancel'), 'player', n), false);
  b.startSpin(['DMG', 'DMG', 'DMG']);
  assert.equal(b.grantSpecial(ability('Reflection'), 'player', 2), false);
});

test('starting bonuses reapply from configuration instead of carrying battle stacks over', () => {
  const b = new CombatSystem(
    { id: 'p', name: 'p', str: 3, startingImpacts: { Reflection: 2 } },
    { id: 'o', name: 'o', atk: 2, maxHp: 10, startingImpacts: { Cancel: 1 } });
  for (const keepStats of [true, false]) {
    play(b, 'DMG');
    grant(b, 'Reflection', 'player', 10);
    b.restart({ keepStats });
    assert.equal(b.state.impacts.player.Reflection, 2);
    assert.equal(b.state.impacts.opponent.Cancel, 1);
  }
});

test('reflected temporary damage strips Restore and armor bypass without moving the effect', () => {
  const b = createTestBattle();
  b.updatePlayer({ def: 100 });
  b.updateOpponent({ def: 1 });
  grant(b, 'Reflection', 'player');
  const [strike] = ability('LifeStrike', 'opponent').effects();
  const [event] = b.applyEffect({ ...strike, restore: true });
  assert.equal(event.recipient, 'opponent');
  assert.equal(b.state.activeEffects[0].target, 'player');
  assert.deepEqual(hp(b), [10, 8]);
  b.removeEffect(strike.id, 'player');
  assert.deepEqual(hp(b), [10, 8]);
});

test('escape preview does not spend a stack and escape redirects only the hit', () => {
  const b = createTestBattle();
  b.updatePlayer({ bld: 50 });
  grant(b, 'Reflection', 'player');
  const preview = b.escapePenalty;
  assert.equal(b.state.impacts.player.Reflection, 1);
  assert.deepEqual(b.escape(), preview);
  assert.deepEqual(hp(b), [10, 6]);
  assert.equal(b.state.player.bld, 46);
  assert.equal(b.state.status, 'escape');
});

test('cancelled reroll attempts spend no stacks until the final combination is accepted', () => {
  const b = createTestBattle();
  b.updatePlayer({ bld: 50 });
  grant(b, 'Cancel', 'player');
  b.startSpin(['ATK','ATK','ATK']);
  b.reelStopped(2);
  assert.ok(b.reroll(['DMG','DMG','DMG']));
  b.reelStopped(3);
  assert.equal(b.acceptSpin().effects[0].cancelled, false);
  assert.equal(b.state.impacts.player.Cancel, 1);
});
