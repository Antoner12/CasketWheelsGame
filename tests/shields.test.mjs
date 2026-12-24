import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestBattle, createUnshieldedElder } from './library.mjs';
import { statusText } from '../src/ui/combat/effect-labels.ts';
import { applyEffects, magnitude } from '../src/combat/over-time.ts';

function effect(id, value, options = {}) {
  return {
    id, name: id, value, target: 'player', attribute: 'shld', frequency: 'once',
    unit: 'turn', stacks: 1, restacking: 'Duration', comboStacking: false, ...options,
  };
}

function play(b, action) {
  assert.ok(b.startSpin(typeof action === 'string' ? [action, action, action] : action));
  b.reelStopped(2);
  b.reelStopped(3);
  const result = b.acceptSpin();
  b.completeTurn();
  b.prepareTurn();
  return result;
}

const hit = n => effect('hit', -n, { attribute: 'currentHp', ignoreDef: true });
const scaled = { restacking: 'Duration+Magnitude', restore: true };
const chunks = b => b.state.player.shieldChunks.map(c => [c.source, c.remaining]);

for (const comboStacking of [false, true]) {
  for (const restacking of ['Duration', 'Duration+Magnitude']) {
    test('combo ' + comboStacking + ' with ' + restacking + ' adds stacks on each application', () => {
      const poison = effect('poison', -2, { attribute: 'currentHp', frequency: 'everyUnit', comboStacking, restacking });
      let state = createTestBattle().state;
      for (const n of [1, 2]) {
        state = applyEffects(state, [poison], 3).state;
        const count = n * (comboStacking ? 3 : 1);
        assert.equal(state.activeEffects[0].stacks, count);
        assert.equal(magnitude(state.activeEffects[0]), restacking === 'Duration' ? -2 : -2 * count);
      }
    });
  }
}

for (const [damage, left] of [[4, 1], [2, 2], [0, 2], [100, 0]]) {
  test('Restore removes only the remainder after ' + damage + ' damage', () => {
    const b = createTestBattle();
    b.applyEffectSet([effect('base', 2), effect('guard', 3, { restore: true })]);
    if (damage) b.applyEffect(hit(damage));
    play(b, 'CASKET');
    assert.equal(b.state.player.currentHp, 10);
    assert.equal(b.state.player.shld, left);
    assert.deepEqual(chunks(b), left ? [['base', left]] : []);
  });
}

test('LIFO, no armor or overflow and healing through a shield', () => {
  const b = createTestBattle();
  b.updatePlayer({ def: 99, currentHp: 4 });
  b.applyEffectSet([effect('amulet', 2), effect('ability', 2), effect('heal', 3, { attribute: 'currentHp' })]);
  b.updateOpponent({ atk: 3 });
  const result = play(b, ['DMG', 'ATK', 'ATK']);
  assert.equal(result.effects[0].shieldChange, -3);
  assert.deepEqual(chunks(b), [['amulet', 1]]);
  b.updateOpponent({ atk: 100 });
  play(b, ['DMG', 'ATK', 'ATK']);
  assert.equal(b.state.player.shld, 0);
  assert.equal(b.state.player.currentHp, 7);
  play(b, ['DMG', 'ATK', 'ATK']);
  assert.equal(b.state.player.currentHp, 6);
});

test('each Frenzy group checks the remaining shield anew', () => {
  const b = createTestBattle();
  b.updatePlayer({ bld: 30 });
  b.applyEffect(effect('guard', 1, { target: 'opponent' }));
  b.activate('frenzy');
  const result = play(b, ['ATK', 'DMG', 'ATK']);
  assert.deepEqual(result.effects.map(e => [e.shieldChange, e.hpChange]), [[-1, 0], [0, -1], [0, -2]]);
});

test('powered attack, cemetery, miasma and escape all respect shields', () => {
  const b = createTestBattle();
  b.applyEffect(effect('guard', 3, { target: 'both' }));
  play(b, ['CASKET', 'ATK', 'ATK']);
  play(b, 'POWER_ATK');
  assert.equal(b.state.opponent.currentHp, 10);
  play(b, 'ENV');
  assert.deepEqual([b.state.player.shld, b.state.opponent.currentHp], [1, 8]);
  play(b, 'ENEMY_ABILITY');
  assert.equal(b.state.player.shld, 0);
  assert.equal(b.state.player.currentHp, 10);
  b.applyEffect(effect('guard', 1));
  assert.equal(b.escape().hpLoss, 0);
  assert.deepEqual(chunks(b), []);
});

test('Duration extensions cannot replenish spent portions, including infinite ones', () => {
  const b = createTestBattle();
  const guard = effect('guard', 4, { restore: true });
  b.applyEffectSet([guard, hit(3), guard]);
  assert.equal(b.state.player.shld, 1);
  b.applyEffectSet([hit(5), { ...guard, infinite: true }]);
  assert.equal(b.state.player.shld, 0);
  assert.equal(b.state.activeEffects[0].stacks, 3);
});

test('scaled stacks expire oldest first while damage consumes newest first', () => {
  const b = createTestBattle();
  const guard = effect('guard', 3, scaled);
  b.applyEffectSet([effect('base', 1), { ...guard, stacks: 2 }, hit(4), { ...guard, infinite: true }]);
  assert.deepEqual(chunks(b), [['base', 1], ['guard', 2], ['guard', 3]]);
  play(b, 'CASKET');
  assert.deepEqual(chunks(b), [['base', 1], ['guard', 3]]);
  b.applyEffectSet([guard, hit(1)]);
  play(b, 'XP');
  assert.equal(b.state.player.shld, 6);
  play(b, 'XP');
  assert.equal(b.state.player.shld, 4);
  b.removeEffect('guard', 'player');
  assert.deepEqual(chunks(b), [['base', 1]]);
});

test('periodic attack grants survive until expiry, permanent chunks and newer grants stay separate', () => {
  const b = createTestBattle('Scel1', 'StrDummy');
  b.applyEffect(effect('guard', 3, { stacks: 2, restore: true, unit: 'attack', frequency: 'everyUnit' }));
  play(b, 'ATK');
  assert.equal(b.state.player.shld, 3);
  b.applyEffectSet([hit(2), effect('base', 5)]);
  play(b, 'ATK');
  assert.deepEqual(chunks(b), [['base', 5]]);
  b.restart({ keepStats: true });
  assert.equal(b.state.player.shld, 0);
  b.applyEffect(effect('base', 5));
  b.updateOpponent({ currentHp: 0 });
  assert.deepEqual(chunks(b), []);
});

test('a set executes in order and checks outcome once, without consuming turns', () => {
  const b = createTestBattle();
  const events = b.applyEffectSet([hit(15), effect('heal', 2, { attribute: 'currentHp' }),
    effect('guard', 5, { restore: true }), hit(7)]);
  assert.deepEqual(events.map(e => e.hpChange), [-10, 2, 0, 0]);
  assert.equal(b.state.status, 'ongoing');
  assert.equal(b.state.activeEffects[0].stacks, 1);
  assert.equal(b.history.length, 0);
});

test('LifeStrike repeats both effects under Wager, fixed stacks despite Frenzy, one clock', () => {
  const b = createUnshieldedElder('StrDummy');
  b.updateOpponent({ currentHp: 460 });
  b.updatePlayer({ bld: 50 });
  b.applyEffect(effect('guard', 1));
  b.activate('wager');
  b.activate('frenzy');
  const spin = play(b, 'ENEMY_ABILITY');
  assert.deepEqual(spin.applications.map(f => f.events.map(e => e.effect.name)),
    Array(2).fill(['Живительный удар', 'Живительная сила']));
  assert.equal(b.state.player.currentHp, 497);
  assert.equal(b.state.opponent.currentHp, 463);
  assert.equal(b.state.activeEffects[0].stacks, 3);
  assert.equal(b.history.length, 1);
  play(b, 'CASKET');
  play(b, 'XP');
  play(b, 'XP');
  assert.equal(b.state.opponent.currentHp, 472);
  assert.deepEqual(b.state.activeEffects, []);
});

test('status text reflects current magnitude and only reports infinite stacks when present', () => {
  const b = createTestBattle();
  const guard = effect('Лай', 1, { ...scaled, attribute: 'def', stacks: 3 });
  b.applyEffect(guard);
  const text = () => statusText(b.state.activeEffects[0]);
  assert.equal(text(), 'Лай\nDEF +3');
  play(b, 'CASKET');
  assert.equal(text(), 'Лай\nDEF +2');
  b.applyEffect({ ...guard, infinite: true, stacks: 1 });
  assert.equal(text(), 'Лай\nDEF +3\nБесконечных стаков: 1');
});

test('one application uses separate combo policies and separate lifetimes', () => {
  const first = effect('A', 1, { ...scaled, attribute: 'def', comboStacking: true });
  const second = effect('B', 1, { ...scaled, attribute: 'def', target: 'opponent' });
  const frame = applyEffects(createTestBattle().state, [first, second], 3);
  assert.deepEqual(frame.state.activeEffects.map(e => e.stacks), [3, 1]);
  assert.deepEqual(frame.events.map(e => e.change), [3, 1]);
});

test('minimum attack damage still applies after negative DEF when ATK is zero', () => {
  const b = createTestBattle();
  b.updateOpponent({ atk: 0 });
  b.applyEffect(effect('curse', -3, { attribute: 'def' }));
  assert.equal(play(b, 'DMG').effects[0].hpChange, -2);
});

test('damage breaks finite and infinite portions without refilling on decay or later removal', () => {
  const b = createTestBattle();
  const guard = effect('ward', 2, scaled);
  b.applyEffectSet([{ ...guard, infinite: true }, guard, hit(10)]);
  play(b, 'CASKET');
  assert.equal(b.state.player.shld, 0);
  b.applyEffect(guard);
  assert.equal(b.state.player.shld, 2);
  b.applyEffect(effect('newer', 7));
  b.removeEffect('ward', 'player');
  assert.deepEqual(chunks(b), [['newer', 7]]);
});

test('innate shield uses equipped DEF once for both combatants, without an active effect', () => {
  const b = createTestBattle('ElderScel', 'StrDummy', 'Luxury_Casket');
  for (const [entity, def, amount] of [[b.state.player, 55, 11], [b.state.opponent, 10, 2]]) {
    assert.equal(entity.def, def);
    assert.equal(entity.shld, amount);
    assert.equal(entity.shieldChunks.length, 1);
    const [chunk] = entity.shieldChunks;
    assert.deepEqual([chunk.source, chunk.initial, chunk.remaining, chunk.temporary],
      ['Врожденный щит', amount, amount, false]);
  }
  assert.deepEqual(b.state.activeEffects, []);
  assert.equal(b.history.length, 0);
  b.updatePlayer({ def: 60 });
  b.updateOpponent({ def: 0 });
  assert.deepEqual([b.state.player.shld, b.state.opponent.shld], [11, 2]);
  b.applyEffect(effect('guard', 3));
  b.applyEffect(hit(5));
  assert.deepEqual(chunks(b), [['Врожденный щит', 9]]);
  assert.equal(b.state.player.currentHp, 525);
  play(b, 'ATK');
  assert.equal(b.state.opponent.shld, 0);
  assert.equal(b.state.opponent.currentHp, 500);
  b.updateOpponent({ def: 15 });
  assert.equal(b.state.opponent.shld, 0);
});

test('each new fight takes complete groups of five DEF, excluding expired bonuses and old shields', () => {
  const b = createTestBattle('ElderScel', 'StrDummy', 'Luxury_Casket');
  for (const [def, amount] of [[4, 0], [5, 1], [9, 1], [10, 2], [60, 12]]) {
    b.updatePlayer({ def });
    b.updateOpponent({ def });
    b.applyEffect(effect('armor', 5, { attribute: 'def', target: 'both', restore: true }));
    assert.equal(b.state.player.def, def + 5);
    b.applyEffect(effect('barrier', 3, { target: 'both' }));
    b.restart({ keepStats: true });
    for (const entity of [b.state.player, b.state.opponent]) {
      assert.equal(entity.def, def);
      assert.equal(entity.shld, amount);
      assert.equal(entity.shieldChunks.length, amount ? 1 : 0);
    }
  }
  b.updateOpponent({ currentHp: 0 });
  assert.deepEqual([b.state.player.shld, b.state.opponent.shld], [0, 0]);
  b.restart();
  assert.deepEqual([b.state.player.shld, b.state.opponent.shld], [11, 2]);
});
