import test from 'node:test';
import assert from 'node:assert/strict';
import { CombatSystem } from '../src/combat/combat-system.ts';
import { emptyImpacts } from '../src/combat/impacts.ts';
import { getSlotDistribution, spin } from '../src/combat/slots.ts';
import { resolveAbility } from '../src/content/ability.ts';
import { loadLibrary } from '../src/content/library.ts';
import { testBattle } from '../src/encounters/test-battle.ts';
import { PlayerProgress } from '../src/progression.ts';
import { files, library } from './library.mjs';

const ability = (id, caster = 'player') => resolveAbility(library, id, caster);
const swap = (role) => ability('AbiSwap', role);
const passive = (Ability, Count = 1) => ({ Ability, Count });

function encounter(hero, enemy, cards = library, deferred) {
  const { participants: { player, opponent }, location } = testBattle(cards, hero, enemy);
  return new CombatSystem(player, opponent, location, {}, undefined, deferred);
}

function play(b, symbols, forced = false) {
  assert.ok(b.startSpin(symbols, { forced }));
  b.reelStopped(3);
  const result = b.acceptSpin();
  b.completeTurn();
  b.prepareTurn();
  return result;
}

test('real passives use the owner as caster before turn one and reset on both restart paths', () => {
  for (const hero of ['ElderScel', 'Scel1', 'Imp1']) {
    for (const enemy of ['Dummy', 'StrDummy', 'Dog1']) {
      const b = encounter(hero, enemy);
      for (const keepStats of [undefined, true, false]) {
        if (keepStats !== undefined) b.restart({ keepStats });
        assert.deepEqual(b.state.impacts.player, {
          ...emptyImpacts.player, Reflection: hero === 'ElderScel' ? 2 : 0, Cancel: enemy === 'Dummy' ? 1 : 0,
        });
        assert.deepEqual(b.state.impacts.opponent, { ...emptyImpacts.opponent, Echo: enemy === 'StrDummy' ? 3 : 0 });
        assert.ok(b.turn.canStart);
        assert.equal(b.state.player.bld, 0);
        assert.deepEqual(b.history, []);
        const result = play(b, ['CASKET', 'ENV', 'DMG']);
        assert.equal(result.effects[0].cancelled, enemy === 'Dummy');
        b.castAbility(ability('SelfCleanse'));
        b.castAbility(ability('Cleanse'));
      }
    }
  }
});

test('passive references, role restrictions, counts and non-combo AbiSwap are validated', () => {
  for (const Passive of [passive('unknown'), passive('Echo', 0), passive('Echo', 1.5), passive('Stun_1')]) {
    const path = 'enemies/Dog1.json';
    assert.throws(() => loadLibrary({ ...files, [path]: { ...files[path], Passive } }));
  }
  const path = 'abilities/AbiSwap.json';
  assert.throws(() => loadLibrary({ ...files, [path]: { ...files[path], Combo: true } }), /Combo/);
});

test('Rewind recasts passive SMP from the checkpoint without repeating ordinary deferred casts', () => {
  const p = new PlayerProgress(library);
  const { participants: { player, opponent } } = testBattle(library, 'ElderScel', 'Dummy');
  let automatic = 0, manual = 0;
  const counted = (id, count) => {
    const source = ability(id);
    return { ...source, effects: () => { count(); return source.effects(); } };
  };
  p.deferred.add(counted('GhostShld', () => manual++), 2);
  player.passive = { ability: counted('LVLUP_LCK', () => automatic++), count: 2 };
  const b = new CombatSystem(player, opponent, {}, {}, undefined, p.deferred);
  const { rewind } = p.beginEncounter(b);
  const start = b.state;
  assert.equal(start.player.shld, 16);
  assert.equal(start.player.lck, player.lck + 5);
  assert.equal(start.activeEffects[0].stacks, 6);
  assert.equal(p.deferred.entries.length, 0);
  for (let i = 1; i <= 3; i++) {
    play(b, ['ATK', 'ATK', 'ATK']);
    b.castAbility(ability('SelfCleanse'));
    rewind();
    assert.equal(manual, 2);
    assert.equal(automatic, (i + 1) * 2);
    assert.deepEqual(b.state, start);
    assert.deepEqual(b.history, []);
  }
});

test('AbiSwap reassigns only the two outcomes per owner, preserving all intervals as LCK changes', () => {
  const b = encounter('ElderScel', 'Dog1');
  for (const role of ['player', 'opponent']) {
    b.castAbility(swap(role), 3);
    b.grantSpecial(swap(), role, 7);
    assert.equal(b.state.impacts[role].AbiSwap, 1);
  }
  const remap = { ATK: 'ABI', ABI: 'ATK', DMG: 'ENEMY_ABILITY', ENEMY_ABILITY: 'DMG' };
  for (const lck of [-500, -7, -1, 0, 3, 10, 500]) {
    b.updatePlayer({ lck });
    b.updateOpponent({ lck: -lck });
    const base = getSlotDistribution('normal', lck, -lck, 50, true);
    const swapped = b.slotDistribution;
    assert.equal(swapped.totalWeight, base.totalWeight);
    assert.deepEqual(swapped.entries, base.entries.map(e => ({ ...e, symbol: remap[e.symbol] ?? e.symbol })));
    for (let i = 0; i < base.totalWeight; i++) {
      const sample = () => (i + 0.5) / base.totalWeight;
      assert.deepEqual(spin(swapped, sample), spin(base, sample).map(id => remap[id] ?? id));
    }
  }
  b.castAbility(ability('SelfCleanse'));
  assert.equal(b.slotDistribution.entries[0].symbol, 'ATK');
  assert.equal(b.state.impacts.opponent.AbiSwap, 1);
  b.castAbility(ability('Cleanse'));
  assert.deepEqual(b.slotDistribution, getSlotDistribution('normal', 500, -500, 50, true));
});

test('the actual drawn skill uses combo, Wager, Frenzy, Cancel and Echo, while the attack reflects', () => {
  const b = encounter('ElderScel', 'StrDummy');
  b.castAbility(swap());
  b.castAbility(ability('Cancel', 'opponent'));
  b.castAbility(ability('Echo'));
  const draw = () => spin(b.slotDistribution, () => 0);
  assert.deepEqual(draw(), ['ABI', 'ABI', 'ABI']);
  assert.ok(play(b, draw()).effects[0].cancelled);
  assert.equal(b.state.impacts.player.Echo, 1);
  b.toggleDebugModifier('wager');
  b.toggleDebugModifier('frenzy');
  const result = play(b, draw());
  assert.deepEqual(result.effects.map(e => [e.action, e.multiplier, e.echoed]), [['ABI', 10, false], ['ABI', 10, true]]);
  assert.deepEqual(result.applications.map(a => a.name), ['Призрачный щит', 'Призрачный щит']);
  assert.equal(b.state.player.shld, 70);
  b.castAbility(ability('SelfCleanse'));
  b.castAbility(swap());
  b.castAbility(ability('Reflection', 'opponent'));
  const pool = b.slotDistribution;
  const attack = spin(pool, () => (pool.entries[0].weight + pool.entries[1].weight + 1) / pool.totalWeight);
  const hit = play(b, attack).effects[0];
  assert.equal(hit.action, 'ATK');
  assert.equal(hit.reflections, 1);
  assert.equal(hit.targetId, b.state.player.id);
});

test('AbiSwap as a passive and active ability remains a single status through stun and is cleansable', () => {
  const data = structuredClone(files);
  data['characters/ElderScel.json'].Passive = passive('AbiSwap', 3);
  data['enemies/Dog1.json'].Ability = 'AbiSwap';
  const b = encounter('ElderScel', 'Dog1', loadLibrary(data));
  assert.equal(b.state.impacts.player.AbiSwap, 1);
  const result = play(b, ['ENEMY_ABILITY', 'ENEMY_ABILITY', 'ENEMY_ABILITY']);
  assert.deepEqual(result.effects[0].impact, { kind: 'AbiSwap', target: 'opponent', stacks: 1 });
  const base = b.slotDistribution;
  assert.deepEqual(base.entries.map(e => e.symbol), ['ABI', 'CASKET', 'ATK', 'ENEMY_ABILITY', 'DMG', 'ENV']);
  b.castAbility(ability('Stun_1'));
  assert.deepEqual(b.slotDistribution, getSlotDistribution('stun', b.state.player.lck, b.state.opponent.lck));
  play(b, ['XP', 'BLD', 'BLD']);
  assert.deepEqual(b.slotDistribution, base);
  b.castAbility(ability('Cleanse'));
  assert.equal(b.state.impacts.opponent.AbiSwap, 0);
  assert.equal(b.state.impacts.player.AbiSwap, 1);
});

test('Ability null rejects AbiSwap silently from passive, starting bonus, queue, cast, grant and casket', () => {
  const data = structuredClone(files);
  for (const path of ['characters/Scel1.json', 'enemies/Dog1.json']) {
    Object.assign(data[path], { Ability: null, Passive: passive('AbiSwap') });
  }
  data['caskets/Old_casket.json'].Ability = 'AbiSwap';
  const { participants: { player, opponent } } = testBattle(loadLibrary(data), 'Scel1', 'Dog1');
  player.startingImpacts = opponent.startingImpacts = { AbiSwap: 1 };
  const p = new PlayerProgress(library);
  p.deferred.add(swap('player'));
  p.deferred.add(swap('opponent'));
  const b = new CombatSystem(player, opponent, {}, {}, undefined, p.deferred);
  assert.deepEqual(p.beginEncounter(b).events, []);
  const base = getSlotDistribution('normal', player.lck, opponent.lck);
  for (const role of ['player', 'opponent']) {
    assert.equal(b.castAbility(swap(role)), null);
    assert.equal(b.grantSpecial(swap(), role, 1), false);
    assert.deepEqual(b.state.impacts, emptyImpacts);
    assert.deepEqual(b.slotDistribution, base);
  }
  b.castAbility(ability('Echo'));
  const result = play(b, ['CASKET', 'CASKET', 'CASKET']);
  assert.deepEqual(result.effects, []);
  assert.deepEqual(result.applications, []);
  assert.equal(b.state.impacts.player.Echo, 1);
  b.toggleDebugModifier('frenzy');
  assert.deepEqual(play(b, ['CASKET', 'ATK', 'CASKET']).effects.map(e => e.action), ['ATK', 'ATK']);
});

test('temporary LCK recalculates swapped weights until expiration and reroll keeps the final outcome', () => {
  const b = encounter('ElderScel', 'Dog1');
  b.updatePlayer({ lck: 1, bld: 50 });
  b.castAbility(swap());
  b.castAbility(ability('LVLUP_LCK'));
  const weight = symbol => b.slotDistribution.entries.find(e => e.symbol === symbol).weight;
  assert.equal(weight('ABI'), 450);
  assert.equal(weight('ATK'), 75);
  for (let i = 0; i < 3; i++) play(b, ['BLANK', 'BLANK', 'BLANK'], true);
  assert.equal(weight('ABI'), 400);
  assert.equal(weight('ATK'), 50);
  b.startSpin(spin(b.slotDistribution, () => 0.46));
  b.reelStopped(2);
  assert.ok(b.reroll(spin(b.slotDistribution, () => 0)));
  b.reelStopped(3);
  assert.deepEqual(b.acceptSpin().symbols, ['ABI', 'ABI', 'ABI']);
  assert.equal(b.state.player.shld, 19);
  assert.equal(b.state.opponent.currentHp, 10);
});
