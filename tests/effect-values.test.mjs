import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestBattle, files, library } from './library.mjs';
import { loadLibrary } from '../src/content/library.ts';
import { testBattle } from '../src/encounters/test-battle.ts';
import { canCast, resolveAbility } from '../src/content/ability.ts';
import { CombatSystem } from '../src/combat/combat-system.ts';
import { valueParameters, readValue } from '../src/combat/effect-value.ts';
import { statusText } from '../src/ui/combat/effect-labels.ts';
import { debugEffect } from '../src/ui/combat/debug-effect.ts';

const ref = (Parameter, Source = 'target', Sign = 1, Mode = 'dynamic') => ({ Parameter, Source, Sign, Mode });
function effect(id, attribute, value, options = {}) {
  return { id, name: id, target: 'player', attribute, value, stacks: 3, unit: 'turn',
    frequency: 'once', restacking: 'Duration', comboStacking: false, restore: true, ...options };
}
function turn(b, symbols = ['CASKET', 'ATK', 'ATK']) {
  assert.ok(b.startSpin(symbols));
  b.reelStopped(2);
  b.reelStopped(3);
  const result = b.acceptSpin();
  b.completeTurn();
  b.prepareTurn();
  return result;
}

test('sources reflect real entity fields, XP remains a destination only', () => {
  const b = createTestBattle();
  b.updatePlayer({ def: 4, lck: -3, bld: 9, currentHp: 7, xp: 10 });
  b.castAbility(resolveAbility(library, 'GhostShld', 'player'));
  for (const [field, n] of Object.entries({ STR: 2, DEF: 4, LCK: -3, ATK: 2, Max_HP: 10, HP: 7, SHLD: 3, BLD: 9, LVL: 2 })) {
    assert.equal(readValue(b.state, ref(field, 'caster', -1), 'opponent', 'player'), -n);
  }
  assert.deepEqual(valueParameters('opponent'), ['DEF','LCK','ATK','Max_HP','HP','SHLD']);
  assert.deepEqual(valueParameters('both'), valueParameters('opponent'));
  for (const value of [ref('XP'), ref('LVL', 'caster'), ref('DEF','other'), ref('ATK','target',0), ref('HP','target',1,'bad')]) {
    assert.throws(() => b.applyEffect(effect('bad', 'def', value)), RangeError);
  }
  for (const key of ['STR','LVL','BLD']) {
    assert.throws(() => b.applyEffect(effect('bad','def',ref(key), {target:'both'})), RangeError);
    assert.throws(() => b.applyEffect(effect('bad','def',ref(key,'caster'), {caster:'opponent'})), RangeError);
  }
  b.applyEffect(effect('exp','xp',ref('BLD'), {restore:false}));
  assert.equal(b.state.player.xp, 19);
});

test('fixed freezes on first application, restacks and samples again only after expiration', () => {
  const b = createTestBattle();
  const buff = effect('f','atk',ref('DEF','target',1,'fixed'), {stacks:1,restacking:'Duration+Magnitude'});
  b.applyEffect(buff);
  b.updatePlayer({def:4});
  b.applyEffect(buff);
  assert.equal(b.state.player.atk,4);
  turn(b);
  assert.equal(b.state.player.atk,3);
  turn(b,['XP','XP','XP']);
  assert.equal(b.state.player.atk,2);
  b.applyEffect(buff);
  assert.equal(b.state.player.atk,6);
});

for (const restacking of ['Duration','Duration+Magnitude']) {
  test('dynamic corrections and restoration with ' + restacking, () => {
    const b = createTestBattle();
    const buff = effect('A','atk',ref('DEF'), {stacks:1,comboStacking:true,restacking});
    b.applyEffectSet([buff],2);
    b.applyEffect(buff);
    const scale = restacking === 'Duration' ? 1 : 3;
    for (const def of [5,0,9,9,1,6]) {
      b.updatePlayer({def});
      assert.equal(b.state.player.atk,2 + scale * def);
      assert.equal(statusText(b.state.activeEffects[0]), 'A\nATK ' + (def ? '+' : '') + scale * def);
    }
    b.removeEffect('A','player');
    assert.equal(b.state.player.atk,2);
  });
}

test('after expiry of source buff, attack bonus changes and lasts exactly one own attack', () => {
  const b = createTestBattle();
  b.applyEffectSet([effect('attack','atk',ref('DEF'), {unit:'attack',stacks:1}),effect('armor','def',4,{stacks:1})]);
  assert.equal(b.state.player.atk,7);
  turn(b,['DMG','ATK','ATK']);
  assert.equal(b.state.player.atk,3);
  assert.equal(turn(b,['ATK','DMG','DMG']).effects[0].hpChange,-3);
  assert.equal(b.state.player.atk,2);
});

test('negative periodic caster value changes only future ticks and restores the actual total', () => {
  const b = createTestBattle();
  b.applyEffect(effect('dot','currentHp',ref('ATK','caster',-1),{caster:'opponent',frequency:'everyUnit',ignoreDef:true}));
  turn(b);
  b.updateOpponent({atk:3});
  assert.equal(b.state.player.currentHp,8);
  turn(b,['XP','XP','XP']);
  assert.equal(b.state.player.currentHp,5);
  b.removeEffect('dot','player');
  assert.equal(b.state.player.currentHp,10);
});

test('one snapshot per group, no recursive propagation', () => {
  const b = createTestBattle();
  b.applyEffectSet([effect('a','atk',ref('DEF')),effect('b','lck',ref('ATK'))]);
  b.updatePlayer({def:4});
  assert.deepEqual([b.state.player.atk,b.state.player.lck],[6,4]);
  b.updateOpponent({def:1});
  assert.equal(b.state.player.lck,7);
});

test('cycles across actors, direct self, longer paths and level derived from XP are rejected locally', () => {
  const b = createTestBattle();
  const cross = (target,caster) => ({target,caster});
  b.applyEffect(effect('a','atk',ref('DEF','caster'),cross('opponent','player')));
  b.applyEffect(effect('b','lck',ref('ATK','caster'),cross('player','opponent')));
  b.castAbility(resolveAbility(library,'Cancel','opponent'));
  const events = b.applyEffectSet([
    effect('c','def',ref('LCK')), effect('d','def',ref('DEF')),
    effect('e','xp',ref('LVL')), effect('f','bld',4,{restore:false}),
  ]);
  assert.deepEqual(events.map(e=>e.kind), ['cycle','cycle','cycle','apply']);
  assert.deepEqual(b.state.activeEffects.map(e=>e.id),['a','b']);
  assert.equal(b.state.player.bld,4);
  assert.equal(b.state.impacts.player.Cancel,1);
  b.removeEffect('a','opponent');
  assert.equal(b.applyEffect(effect('c','def',ref('LCK')))[0].kind,'apply');
});

test('dynamic shield adjusts capacity, never replenishes already spent units', () => {
  const b = createTestBattle();
  b.updatePlayer({def:6});
  b.applyEffect(effect('shield','shld',ref('DEF')));
  turn(b,['DMG','ATK','ATK']);
  assert.equal(b.state.player.shld,4);
  for (const def of [7,1,5,5]) {
    b.updatePlayer({def});
    assert.equal(b.state.player.shld,Math.max(0,def-2));
  }
  b.removeEffect('shield','player');
  assert.equal(b.state.player.shld,0);
});

function cardsWith(path, patches) {
  const cards = structuredClone(files);
  const card = cards['abilities/' + path + '.json'];
  card.Effects = patches.map(p=>({...card.Effects[0], ...p}));
  return loadLibrary(cards);
}

test('Environmental reads both targets independently, rejects caster and unavailable fields', () => {
  for (const value of [ref('ATK','caster'),ref('STR'),ref('XP')]) {
    assert.throws(()=>cardsWith('Zombies',[{Value:value}]));
  }
  const cards = cardsWith('Zombies',[{Value:ref('ATK','target',-1)}]);
  const {participants,location} = testBattle(cards);
  const b = new CombatSystem(participants.player,participants.opponent,location);
  b.updateOpponent({atk:4});
  turn(b,['ENV','ENV','ENV']);
  assert.deepEqual([b.state.player.currentHp,b.state.opponent.currentHp],[8,6]);
});

test('Frenzy keeps the turn and valid components of a conflicting enemy ability', () => {
  const cards = cardsWith('ScaryBark',[
    {Parameter:'DEF',Value:ref('ATK','caster')},
    {Parameter:'LCK',Value:2},
  ]);
  const {participants,location} = testBattle(cards,'Scel1','Dog1');
  const b = new CombatSystem(participants.player,participants.opponent,location);
  b.applyEffect(effect('a','atk',ref('DEF'),{target:'opponent'}));
  b.toggleDebugModifier('frenzy');
  const result = turn(b,['ENEMY_ABILITY','ATK','DMG']);
  assert.deepEqual(result.applications[0].events.map(e=>e.kind),['cycle','apply']);
  assert.equal(b.state.opponent.lck,3);
  assert.ok(b.state.opponent.currentHp<10 && b.state.player.currentHp<10);
  assert.equal(b.history.length,1);
  assert.equal(b.state.activeEffects[0].stacks,2);
});

test('caster-specific debug effects and card restrictions', () => {
  const fields = effect('x','atk',ref('DEF','caster'));
  assert.notEqual(debugEffect({...fields,caster:'opponent'}).id,debugEffect({...fields,caster:'player'}).id);
  const cards = cardsWith('GhostShld',[{Value:ref('STR','caster')}]);
  assert.equal(canCast(cards.abilities.get('GhostShld'),'opponent'),false);
  assert.throws(()=>cardsWith('ScaryBark',[{Value:ref('STR','caster')}]));
});

test('zero-sized dynamic shield can grow, a spent one cannot reappear, including after reapplication', () => {
  const b = createTestBattle();
  const buff = effect('ward','shld',ref('BLD'));
  b.applyEffect(buff);
  b.updatePlayer({bld:2});
  assert.equal(b.state.player.shld,2);
  turn(b,['DMG','ATK','ATK']);
  b.applyEffect(buff);
  b.updatePlayer({bld:5});
  assert.equal(b.state.player.shld,0);
  assert.equal(b.state.player.currentHp,10);
});

test('a changing dynamic bonus does not replay capped healing or repeat instant casts', () => {
  const b = createTestBattle();
  b.updatePlayer({def:6});
  b.applyEffect(effect('heal','currentHp',ref('DEF')));
  b.applyEffect(effect('blood','bld',ref('DEF'),{restore:false}));
  b.updatePlayer({currentHp:3,def:5});
  assert.deepEqual([b.state.player.currentHp,b.state.player.bld],[3,6]);
  b.updatePlayer({def:7});
  assert.equal(b.state.player.currentHp,5);
  b.removeEffect('heal','player');
  assert.equal(b.state.player.currentHp,3);
});

test('a both-target fixed effect reads a shared caster before either write', () => {
  const b = createTestBattle();
  b.applyEffect(effect('both','atk',ref('ATK','caster',1,'fixed'),{target:'both',caster:'player'}));
  assert.deepEqual([b.state.player.atk,b.state.opponent.atk],[4,4]);
});

test('paying blood, taking damage and healing update dependent stats immediately', () => {
  const b = createTestBattle();
  b.updatePlayer({bld:20});
  b.applyEffectSet([effect('rage','atk',ref('BLD')), effect('health','lck',ref('HP'))]);
  b.activate('wager');
  assert.equal(b.state.player.atk,12);
  turn(b,['DMG','ATK','ATK']);
  assert.equal(b.state.player.lck,b.state.player.currentHp+1);
  b.restoreHealth('player');
  assert.equal(b.state.player.lck,11);
});

test('opponent source reads the other fighter even for a self cast, fixed and dynamic', () => {
  for (const mode of ['fixed', 'dynamic']) {
    const b = createTestBattle('Scel1', 'StrDummy');
    b.applyEffect(effect('power', 'atk', ref('SHLD', 'opponent', 1, mode), { caster: 'player' }));
    assert.equal(b.state.player.atk, 4);
    turn(b, ['ATK', 'ENV', 'ENV']);
    assert.equal(b.state.opponent.shld, 0);
    assert.equal(b.state.player.atk, mode === 'fixed' ? 4 : 2);
    b.removeEffect('power', 'player');
    assert.equal(b.state.player.atk, 2);
  }
});

test('opponent source in library cards uses real actor fields and requires a caster', () => {
  const data = structuredClone(files);
  const card = data['abilities/AtkBoost.json'];
  card.Effects[0].Value = ref('BLD', 'opponent');
  const cards = loadLibrary(data);
  const ability = cards.abilities.get('AtkBoost');
  assert.equal(canCast(ability, 'player'), false);
  assert.equal(canCast(ability, 'opponent'), true);
  const b = createTestBattle();
  b.updatePlayer({ bld: 7 });
  b.castAbility(resolveAbility(cards, 'AtkBoost', 'opponent'));
  assert.equal(b.state.opponent.atk, 9);
  for (const field of ['STR', 'LVL', 'BLD']) {
    assert.throws(() => b.applyEffect(effect('bad', 'atk', ref(field, 'opponent'), { caster: 'player' })), RangeError);
  }
  assert.throws(() => b.applyEffect(effect('bad', 'atk', ref('DEF', 'opponent'), { target: 'both' })), RangeError);
});

test('opponent references participate in cross-fighter cycle detection', () => {
  const b = createTestBattle();
  b.applyEffect(effect('power', 'atk', ref('DEF', 'opponent'), { caster: 'player' }));
  const events = b.applyEffect(effect('armor', 'def', ref('ATK', 'opponent'), { caster: 'opponent', target: 'opponent' }));
  assert.equal(events[0].kind, 'cycle');
  assert.equal(b.state.activeEffects.length, 1);
});
