import test from 'node:test';
import assert from 'node:assert/strict';
import { CombatSystem } from '../src/combat/combat-system.ts';
import { DeferredEffects } from '../src/combat/deferred.ts';
import { resolveAbility } from '../src/content/ability.ts';
import { describeApplication, describeTick } from '../src/ui/combat/effect-labels.ts';
import { library } from './library.mjs';

const card = (id, role = 'player') => resolveAbility(library, id, role);
const save = role => card('Unkillable', role);
const stacks = (b, role = 'opponent') => b.state.impacts[role].Unkillable;
const attack = ['ATK', 'ENV', 'ENV'];

function battle(player = {}, enemy = {}, deferred) {
  return new CombatSystem(
    { id: 'hero', name: 'Hero', str: 5, ...player },
    { id: 'enemy', name: 'Enemy', maxHp: 10, atk: 3, ...enemy },
    { onEnvironmental: resolveAbility(library, 'Zombies') }, {}, undefined, deferred,
  );
}

function play(b, symbols = attack) {
  assert.ok(b.startSpin(symbols));
  b.reelStopped(3);
  const result = b.acceptSpin();
  b.completeTurn();
  b.prepareTurn();
  return result;
}

function hp(value, props = {}) {
  return { id: 'hp', name: 'HP', target: 'opponent', attribute: 'currentHp', value,
    unit: 'turn', frequency: 'once', stacks: 1, restacking: 'Duration', comboStacking: false, ...props };
}

test('nonlethal, exact lethal and overkill spend zero, one and one stack respectively', () => {
  const b = battle({}, { xpBounty: 5 });
  b.castAbility(save('opponent'));
  b.castAbility(save('opponent'));
  assert.equal(stacks(b), 2);
  for (const [saved, change, count] of [[false, -5, 2], [true, -4, 1], [true, 0, 0]]) {
    const hit = play(b).effects[0];
    assert.deepEqual([hit.saved, hit.hpChange, stacks(b)], [saved, change, count]);
    assert.equal(b.state.status, 'ongoing');
    assert.equal(b.state.player.xp, 0);
  }
  assert.equal(play(b).status, 'victory');
  assert.equal(b.state.player.xp, 5);
});

test('3 HP, one stack, a 5 HP attack and a 1 HP tick resolve separately in the same spin', () => {
  const b = battle({}, { currentHp: 3 });
  b.castAbility(save('opponent'));
  b.applyEffect(hp(-1, { frequency: 'everyUnit' }));
  const r = play(b);
  assert.equal(r.effects[0].saved, true);
  assert.equal(r.effects[0].hpChange, -2);
  assert.equal(r.effects[0].state.opponent.currentHp, 1);
  assert.equal(r.effects[0].state.impacts.opponent.Unkillable, 0);
  assert.equal(r.overTime[0].events[0].hpChange, -1);
  assert.equal(r.status, 'victory');
});

test('Echo and Frenzy resolve each lethal group, including consecutive hits at 1 HP', () => {
  const b = battle({}, { currentHp: 1 });
  b.castAbility(save('opponent'), 2);
  b.castAbility(card('Echo'));
  b.toggleDebugModifier('frenzy');
  const r = play(b, ['ATK', 'DMG', 'ATK']);
  assert.deepEqual(r.effects.map(e => [e.action, e.saved, e.hpChange]), [
    ['ATK', true, 0], ['ATK', true, 0], ['DMG', false, -3], ['ATK', false, -1],
  ]);
  assert.equal(r.status, 'victory');
});

test('shield and DEF prevent spending. OneShot bypasses both, but still triggers Unkillable', () => {
  const b = battle({}, { def: 10, currentHp: 3 });
  b.castAbility(save('opponent'));
  assert.equal(play(b).effects[0].shieldChange, -2);
  assert.equal(play(b).effects[0].hpChange, -1);
  assert.equal(stacks(b), 1);
  b.castAbility(card('GhostShld', 'opponent'));
  const [event] = b.castAbility(card('OneShot'));
  assert.deepEqual([event.saved, event.hpChange, b.state.opponent.shld, stacks(b)], [true, -1, 3, 0]);
  assert.match(describeApplication([event]), /Бессмертие/);
  b.castAbility(card('OneShot'));
  assert.equal(b.state.status, 'victory');
});

test('reflection redirects the lethal check to the recipient and keeps other action costs', () => {
  const b = battle({ currentHp: 1 });
  for (const id of ['Unkillable', 'IgnoreDef', 'Piercing']) b.castAbility(card(id));
  b.castAbility(save('opponent'));
  b.castAbility(card('Reflection', 'opponent'));
  const hit = play(b).effects[0];
  assert.deepEqual([hit.targetId, hit.reflections, hit.saved, hit.hpChange], ['hero', 1, true, 0]);
  assert.equal(stacks(b), 1);
  assert.equal(stacks(b, 'player'), 0);
  assert.equal(b.state.impacts.player.IgnoreDef + b.state.impacts.player.Piercing, 0);
});

test('environmental hits on both sides and separate statements check each recipient independently', () => {
  const b = battle({ currentHp: 2 }, { currentHp: 1 });
  b.castAbility(save('player'));
  b.castAbility(save('opponent'), 3);
  const r = play(b, ['ENV', 'ATK', 'ATK']);
  assert.deepEqual(r.applications[0].events.map(e => [e.recipient, e.saved]), [['player', true], ['opponent', true]]);
  assert.equal(b.state.player.currentHp, 1);
  const events = b.applyEffectSet([hp(-8), hp(-1), hp(-2)]);
  assert.deepEqual(events.map(e => e.saved), [true, true, false]);
  assert.equal(b.state.status, 'victory');
});

test('a passive, deferred casts and the active slot share ordinary combo stacking and Rewind', () => {
  const queue = new DeferredEffects();
  queue.add(save('opponent'), 2);
  queue.add(card('OneShot'));
  const b = battle({ characterAbility: save('player'), passive: { ability: save('player'), count: 2 } },
    { secondaryAbility: save('opponent') }, queue);
  const { events, rewind } = b.captureStart();
  assert.ok(events[0].saved);
  assert.equal(b.state.opponent.currentHp, 1);
  assert.equal(stacks(b), 1);
  assert.equal(stacks(b, 'player'), 2);
  b.toggleDebugModifier('wager');
  play(b, ['ABI', 'ABI', 'ABI']);
  assert.equal(stacks(b, 'player'), 8);
  play(b, ['ENEMY_ABILITY', 'ENEMY_ABILITY', 'ENV']);
  assert.equal(stacks(b), 3);
  b.setDebugUnkillable('player', true);
  rewind();
  assert.equal(stacks(b, 'player'), 2);
  assert.equal(stacks(b), 1);
  assert.equal(b.state.impacts.player.debugUnkillable, undefined);
});

test('periodic damage and its tooltip use the actual saved amount', () => {
  const b = battle({}, { currentHp: 2 });
  b.castAbility(save('opponent'));
  b.castAbility(card('GraveMiasm'), 3);
  const event = play(b, ['DMG', 'ENV', 'ENV']).overTime[0].events[0];
  assert.ok(event.saved);
  assert.equal(event.hpChange, -1);
  assert.match(describeTick(event), /Бессмертие/);
  assert.equal(b.state.activeEffects[0].stacks, 2);
});

test('a lethal reversal of a temporary heal on expiry or removal consumes one stack', () => {
  for (const remove of [true, false]) {
    const b = battle({}, { currentHp: 2 });
    b.castAbility(save('opponent'), 2);
    b.applyEffect(hp(5, { restore: true }));
    b.updateOpponent({ currentHp: 3 });
    const [event] = remove ? b.removeEffect('hp', 'opponent') : play(b, ['DMG', 'ATK', 'ENV']).overTime[0].events;
    assert.equal(event.saved, true);
    assert.equal(b.state.opponent.currentHp, 1);
    assert.equal(stacks(b), 1);
    assert.equal(b.state.activeEffects.length, 0);
  }
});

test('dynamic HP loss uses the shared check and does not replay the same adjustment', () => {
  const b = battle({}, { currentHp: 3 });
  b.castAbility(save('opponent'), 2);
  b.applyEffect(hp({ Source: 'target', Parameter: 'LCK', Sign: -1, Mode: 'dynamic' }, { restore: true }));
  const events = b.applyEffect(hp(10, { id: 'luck', attribute: 'lck' }));
  assert.ok(events.some(e => e.kind === 'refresh' && e.saved));
  assert.equal(b.state.opponent.currentHp, 1);
  b.updateOpponent({ lck: 0 });
  assert.equal(stacks(b), 1);
  b.updateOpponent({ lck: 1 });
  assert.equal(stacks(b), 0);
  assert.equal(b.state.opponent.currentHp, 1);
});

for (const role of ['player', 'opponent']) {
  test(role + ' debug stack protects ordinary stacks, survives cleanse and can be disabled', () => {
    const b = battle();
    const kill = () => b.castAbility(card('OneShot', role === 'player' ? 'opponent' : 'player'));
    b.castAbility(save(role), 2);
    b.setDebugUnkillable(role, true);
    b.setDebugUnkillable(role, true);
    for (let n = 0; n < 4; n++) assert.ok(kill()[0].saved);
    assert.equal(stacks(b, role), 2);
    b.setDebugUnkillable(role, false);
    assert.equal(stacks(b, role), 2);
    assert.ok(kill()[0].saved);
    assert.equal(stacks(b, role), 1);
    b.setDebugUnkillable(role, true);
    b.castAbility(card(role === 'player' ? 'SelfCleanse' : 'Cleanse'));
    assert.equal(stacks(b, role), 0);
    assert.ok(kill()[0].saved);
    b.setDebugUnkillable(role, false);
    kill();
    assert.equal(b.state.status, role === 'player' ? 'defeat' : 'victory');
  });
}

test('editing HP respects ordinary and debug stacks, locked spins cannot toggle the checkbox', () => {
  const b = battle();
  b.castAbility(save('player'));
  b.setDebugUnkillable('opponent', true);
  b.updatePlayer({ currentHp: 0 });
  b.updateOpponent({ currentHp: 0 });
  assert.deepEqual([b.state.player.currentHp, b.state.opponent.currentHp], [1, 1]);
  assert.equal(stacks(b, 'player'), 0);
  b.startSpin(attack);
  b.setDebugUnkillable('opponent', false);
  assert.ok(b.state.impacts.opponent.debugUnkillable);
  b.restart({ keepStats: true });
  assert.equal(b.state.impacts.opponent.debugUnkillable, undefined);
});

test('dynamic loss tied to a stun reward still grants the reward and reports the save', () => {
  const b = battle({}, { currentHp: 2 });
  b.castAbility(save('opponent'));
  b.castAbility(card('Stun_1'));
  b.applyEffect(hp({ Source: 'caster', Parameter: 'BLD', Sign: -1, Mode: 'dynamic' },
    { caster: 'player', restore: true }));
  const r = play(b, ['BLD', 'XP', 'XP']);
  assert.equal(b.state.player.bld, 10);
  assert.equal(r.effects[0].state.opponent.currentHp, 1);
  // Expiry restores just the one HP that was actually lost.
  assert.equal(b.state.opponent.currentHp, 2);
  assert.equal(stacks(b), 0);
  assert.match(describeApplication(r.effects[0].refreshEvents), /Бессмертие/);
});
