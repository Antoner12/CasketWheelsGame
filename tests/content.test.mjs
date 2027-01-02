import assert from 'node:assert/strict';
import test from 'node:test';
import { readdirSync } from 'node:fs';
import { CombatSystem } from '../src/combat/combat-system.ts';
import { loadLibrary } from '../src/content/library.ts';
import { combinePlayer, resolveAbility, testBattle } from '../src/encounters/test-battle.ts';
import { createTestBattle, createUnshieldedElder, files, library } from './library.mjs';

function play(battle, action, modifiers = []) {
  for (const modifier of modifiers) assert.ok(battle.activate(modifier));
  assert.ok(battle.startSpin([action, action, action]));
  battle.reelStopped(2);
  battle.reelStopped(3);
  const result = battle.acceptSpin();
  battle.beginOverTime();
  battle.completeTurn();
  battle.prepareTurn();
  return result;
}

test('every configured PNG exists with the exact spelling and case', () => {
  for (const kind of ['characters', 'caskets', 'locations', 'enemies', 'items', 'trinkets']) {
    const directory = kind === 'trinkets' ? 'items' : kind;
    const names = readdirSync(new URL('../public/assets/' + directory + '/', import.meta.url));
    for (const { Sprite } of library[kind].values()) {
      if (Sprite) assert.ok(names.includes(Sprite), kind + '/' + Sprite);
    }
  }
});

test('item definitions and location metadata are available without equipping items', () => {
  for (const [id, stat] of [['Dummy Armor', 'DEF'], ['Dummy Weapon', 'ATK'], ['Dummy Charm', 'LCK']]) {
    const item = library.items.get(id);
    assert.deepEqual([item.Stat, item.Stat_gain, item.Sprite, item.Ability], [stat, 5, null, null]);
  }
  assert.equal(library.locations.get('GraveyardDebug').Music, 'Debug_Theme');
});

for (const hero of ['Scel1', 'ElderScel']) {
  for (const enemy of ['Dummy', 'Dog1']) {
    test(hero + ' vs ' + enemy + ' combines card stats, caps each pair of weights and resets', () => {
      const b = createTestBattle(hero, enemy);
      const initial = b.state;
      const { player: p, opponent: o } = initial;
      const elder = hero === 'ElderScel';
      assert.deepEqual([p.id, o.id, o.atk, o.def, o.currentHp, o.lck], [hero, enemy, 2, 0, 10, 1]);
      assert.deepEqual([p.str, p.def, p.lck, p.atk, p.currentHp, p.maxHp],
        elder ? [100, 50, 26, 100, 500, 500] : [2, 1, 1, 2, 10, 10]);
      assert.equal(b.slotDistribution.effectiveLuck, elder ? 25 : 0);
      assert.deepEqual(b.slotDistribution.entries.map(e => e.weight),
        elder ? [650, 75, 75, 150, 25, 50] : [400, 50, 400, 50, 50]);
      play(b, 'ENEMY_ABILITY');
      assert.equal(b.state.activeEffects[0].id, enemy === 'Dummy' ? 'GraveMiasm:0' : 'ScaryBark:0');
      b.restart();
      assert.deepEqual(b.state, initial);
    });
  }
}

test('all three bonuses apply before deriving player stats', () => {
  const { character, casket } = testBattle(library);
  const p = combinePlayer(character, { ...casket, STR: 3, DEF: 4, LCK: -1 });
  assert.deepEqual([p.str, p.def, p.lck, p.atk, p.maxHp], [5, 5, -1, 5, 25]);
});

for (const [mods, combo] of [
  [[], 3], [['wager'], 6], [['frenzy'], 5], [['wager', 'frenzy'], 10],
]) {
  test('triple symbols with ' + (mods.join(' + ') || 'no modifiers') + ' apply one group with the calculated M', () => {
    function run(action, enemy = 'Dummy') {
      const battle = createUnshieldedElder(enemy);
      battle.updatePlayer({ bld: 50 });
      const result = play(battle, action, mods);
      assert.equal(result.effects[0].multiplier, combo);
      if (action !== 'CASKET') assert.equal(result.applications.length, 1);
      return battle;
    }

    const stun = run('CASKET');
    assert.equal(stun.state.stunSpinsRemaining, combo);
    play(stun, 'XP');
    assert.equal(stun.state.stunSpinsRemaining, combo - 1);

    const miasma = run('ENEMY_ABILITY');
    const duration = combo;
    assert.equal(miasma.state.player.currentHp, 500 - 2 * duration);
    assert.equal(miasma.state.activeEffects[0].stacks, duration - 1);
    for (let i = 1; i < duration; i++) play(miasma, miasma.slotMode === 'stun' ? 'XP' : 'CASKET');
    assert.equal(miasma.state.player.currentHp, 500 - duration * (duration + 1));
    assert.deepEqual(miasma.state.activeEffects, []);

    const bark = run('ENEMY_ABILITY', 'Dog1');
    assert.equal(bark.state.activeEffects[0].stacks, duration);
    for (let i = 0; i < duration; i++) {
      assert.equal(bark.state.opponent.def, duration - i);
      play(bark, bark.slotMode === 'stun' ? 'XP' : 'CASKET');
    }
    assert.equal(bark.state.opponent.def, 0);
    assert.deepEqual(bark.state.activeEffects, []);

    const zombies = run('ENV');
    assert.equal(zombies.state.player.currentHp, 500 - 2);
    assert.equal(zombies.state.opponent.currentHp, 10 - 2);
    assert.deepEqual(zombies.state.activeEffects, []);
  });
}

test('new cards resolve by ID and a casket can apply multiple SMP effects instead of stun', () => {
  const extra = structuredClone(files);
  const guard = extra['abilities/ScaryBark.json'].Effects[0];
  extra['characters/new.json'] = { ...extra['characters/Scel1.json'], ID: 'hero', STR: 7 };
  extra['enemies/new.json'] = { ...extra['enemies/Dog1.json'], ID: 'wolf', ATK: 5 };
  extra['abilities/dual.json'] = {
    ID: 'dual', Name: 'Dual', Icon: '*', Type: 'SMP',
    Effects: [guard, { ...guard, Target: 'opponent', Value: -1 }],
  };
  extra['caskets/Old_casket.json'].Ability = 'dual';
  const { participants: { player, opponent }, location } = testBattle(loadLibrary(extra), 'hero', 'wolf');
  const b = new CombatSystem(player, opponent, location);
  assert.deepEqual([b.state.player.maxHp, b.state.opponent.atk], [35, 5]);
  b.updatePlayer({ bld: 10 });
  assert.equal(play(b, 'CASKET', ['wager']).applications.length, 1);
  assert.equal(b.slotMode, 'normal');
  assert.deepEqual([b.state.player.def, b.state.opponent.def], [7, -6]);
  assert.deepEqual(b.state.activeEffects.map(e => e.id), ['dual:0', 'dual:1']);
});

test('a newly discovered casket changes the sprite, stats and caster of the same ability', () => {
  const alt = { ...files['caskets/Old_casket.json'], ID: 'Other', Sprite: 'Other.png',
    STR: 3, DEF: 4, LCK: 5, Ability: 'GraveMiasm' };
  const cards = loadLibrary({ ...files, 'caskets/other.json': alt,
    'enemies/StrDummy.json': { ...files['enemies/StrDummy.json'], Passive: null, Ability: 'GraveMiasm' } });
  const { participants, sprites, location } = testBattle(cards, 'Scel1', 'StrDummy', 'Other');
  const b = new CombatSystem(participants.player, participants.opponent, location);
  const p = b.state.player;
  assert.equal(sprites.casket, 'assets/caskets/Other.png');
  assert.deepEqual([p.str, p.def, p.lck, p.atk, p.maxHp], [5, 5, 5, 5, 25]);
  play(b, 'CASKET');
  assert.deepEqual([b.state.opponent.currentHp, b.state.opponent.shld], [500, 0]);
  assert.equal(b.slotMode, 'normal');
  play(b, 'ENEMY_ABILITY');
  assert.deepEqual(b.state.activeEffects.map(e => [e.id, e.target, e.stacks]),
    [['GraveMiasm:0', 'opponent', 1], ['GraveMiasm:0', 'player', 2]]);
});

for (const hero of ['Scel1', 'ElderScel']) {
  test(hero + ' vs Strong Dummy uses LifeStrike, uses own stats and resets', () => {
    const b = createTestBattle(hero, 'StrDummy');
    const o = b.state.opponent;
    assert.equal(library.enemies.get(o.id).Ability, 'LifeStrike');
    assert.deepEqual([o.name, o.instrumentalName, o.maxHp, o.atk, o.def, o.lck],
      ['Сильный Дамми', 'Сильным Дамми', 500, 5, 10, 5]);
    assert.equal(b.slotDistribution.effectiveLuck, hero === 'Scel1' ? -4 : 21);
    play(b, 'ENEMY_ABILITY');
    assert.deepEqual([b.state.player.currentHp, b.state.player.shld], hero === 'Scel1' ? [7, 0] : [500, 7]);
    b.restart();
    assert.equal(b.state.opponent.currentHp, 500);
    assert.deepEqual(b.state.activeEffects, []);
  });
}

test('malformed cards fail before selection', () => {
  function invalid(mutate, expected) {
    const copy = structuredClone(files);
    mutate(copy);
    assert.throws(() => loadLibrary(copy), expected);
  }
  invalid(f => { f['enemies/copy.json'] = f['enemies/Dummy.json']; }, /Duplicate ID/);
  invalid(f => { f['enemies/Dog1.json'].Ability = 'absent'; }, /Dog1.*absent/);
  invalid(f => { f['characters/Scel1.json'].STR = '2'; }, /Scel1.json.*STR/);
  invalid(f => { f['abilities/Stun_2.json'].StunSlotsMultiplier = 0; }, /StunSlotsMultiplier/);
  invalid(f => { f['abilities/GraveMiasm.json'].Effects[0].Parameter = 'Max_HP'; }, /GraveMiasm.json.*Parameter/);
  invalid(f => { f['abilities/ScaryBark.json'].Effects[0].Parameter = 'XP'; }, /Dog1.*XP/);
  invalid(f => { f['abilities/GraveMiasm.json'].Effects[0].Stacks = 0; }, /Stacks/);
  invalid(f => { f['abilities/GraveMiasm.json'].Effects[0].Restacking = 'Combo'; }, /Restacking/);
  invalid(f => { f['abilities/GraveMiasm.json'].Effects[0].Duration_Unit = 'day'; }, /Duration_Unit/);
  invalid(f => { f['abilities/ScaryBark.json'].Effects = []; }, /Effects/);
  invalid(f => { f['enemies/Dummy.json'].Sprite = '../missing.png'; }, /Sprite/);
});

function withCasketAbility(Ability) {
  const path = 'caskets/Old_casket.json';
  const cards = loadLibrary({ ...files, [path]: { ...files[path], Ability } });
  const { participants, location } = testBattle(cards, 'Scel1', 'StrDummy');
  return new CombatSystem(participants.player, participants.opponent, location);
}

test('Elder retains the independent casket stun', () => {
  assert.equal(library.characters.get('ElderScel').Ability, 'GhostShld');
  const b = createTestBattle('ElderScel');
  play(b, 'CASKET');
  assert.equal(b.slotMode, 'stun');
  assert.equal(b.state.player.shld, 10);
});

test('FlashHeal and GhostShld grant three units per combo symbol once', () => {
  for (const [id, stat] of [['FlashHeal', 'currentHp'], ['GhostShld', 'shld']]) {
    const b = withCasketAbility(id);
    b.updatePlayer({ currentHp: 1 });
    const before = b.state.player[stat];
    play(b, 'CASKET');
    assert.equal(b.state.player[stat], before + 9);
    assert.deepEqual(b.state.activeEffects, []);
  }
});

test('AtkBoost adds two attack and extends duration without increasing magnitude', () => {
  const b = withCasketAbility('AtkBoost');
  play(b, 'CASKET');
  assert.equal(b.state.player.atk, 4);
  assert.equal(b.state.activeEffects[0].stacks, 3);
  play(b, 'CASKET');
  assert.equal(b.state.player.atk, 4);
  assert.equal(b.state.activeEffects[0].stacks, 6);
  play(b, 'ENV');
  assert.equal(b.state.activeEffects[0].stacks, 6);
  for (let i = 0; i < 6; i++) play(b, 'ATK');
  assert.equal(b.state.player.atk, 2);
  assert.deepEqual(b.state.activeEffects, []);
});

test('debug modifiers are free, share turn locks and clear after one spin', () => {
  const b = createTestBattle('ElderScel');
  for (const key of ['wager', 'frenzy']) {
    assert.equal(b.activate(key), false);
    assert.ok(b.toggleDebugModifier(key));
    assert.equal(b.turn[key].status, 'active');
    assert.ok(b.toggleDebugModifier(key));
    assert.equal(b.turn[key].status, 'unaffordable');
    assert.ok(b.toggleDebugModifier(key));
  }
  assert.equal(b.state.player.bld, 0);
  play(b, 'ENEMY_ABILITY');
  assert.equal(b.turn.wager.status, 'unaffordable');
  assert.equal(b.turn.frenzy.status, 'unaffordable');
});

test('direct casts use the selected caster and do not consume a turn', () => {
  const b = createTestBattle();
  for (const role of ['player', 'opponent']) {
    b.castAbility(resolveAbility(library, 'GhostShld', role));
    assert.equal(b.state[role].shld, 3);
  }
  b.castAbility(resolveAbility(library, 'LifeStrike', 'opponent'));
  assert.equal(b.state.player.shld, 0);
  assert.equal(b.state.activeEffects[0].target, 'opponent');
  assert.equal(b.state.activeEffects[0].stacks, 2);
  b.castAbility(resolveAbility(library, 'Stun_1', 'player'));
  assert.equal(b.slotMode, 'stun');
  assert.ok(b.startSpin(['XP', 'XP', 'XP']));
  assert.equal(b.toggleDebugModifier('wager'), false);
  assert.equal(b.castAbility(resolveAbility(library, 'GhostShld', 'player')), null);
});

test('debug combo respects card flags and switching off paid wager never refunds blood', () => {
  const b = createTestBattle('ElderScel');
  b.updatePlayer({ bld: 500 });
  assert.ok(b.activate('wager'));
  assert.ok(b.toggleDebugModifier('wager'));
  assert.equal(b.state.player.bld, 490);
  b.castAbility(resolveAbility(library, 'Zombies', 'player'), 3);
  assert.deepEqual([b.state.player.currentHp, b.state.player.shld], [500, 8]);
  b.castAbility(resolveAbility(library, 'GhostShld', 'player'), 3);
  assert.equal(b.state.player.shld, 8 + 9);
});

test('ABI is absent without a character ability and during stun', () => {
  const ordinary = createTestBattle();
  const elder = createTestBattle('ElderScel');
  play(elder, 'CASKET');
  for (const b of [ordinary, elder]) {
    assert.ok(!b.slotDistribution.entries.some(e => e.symbol === 'ABI'));
    assert.throws(() => b.startSpin(['ABI', 'ABI', 'ABI']), RangeError);
  }
});

test('ABI uses character icon, luck and the regular combo and wager rules', () => {
  const b = createTestBattle('ElderScel');
  for (const [luck, weight] of [[-20, 25], [-1, 45], [0, 50], [1, 55], [20, 75]]) {
    b.updatePlayer({ lck: b.state.opponent.lck + luck });
    const { entries, totalWeight } = b.slotDistribution;
    assert.equal(totalWeight, 950 + weight);
    assert.deepEqual(entries[2], { symbol: 'ABI', weight, probability: weight / totalWeight });
  }
  b.updatePlayer({ bld: 50 });
  const result = play(b, 'ABI', ['wager']);
  assert.equal(result.applications[0].icon, library.abilities.get('GhostShld').Icon);
  assert.equal(b.state.player.shld, 10 + 18);
  assert.equal(b.state.opponent.shld, 0);
});

test('mixed stun casts use their own multipliers in application order and reset cleanly', () => {
  const b = createTestBattle();
  const cast = (id, combo) => b.castAbility(resolveAbility(library, id, 'player'), combo);
  cast('Stun_2', 2);
  cast('Stun_3', 1);
  cast('Stun_1', 1);
  assert.equal(b.state.stunSpinsRemaining, 4);
  for (const bonus of [3, 3, 5, 1]) {
    assert.equal(play(b, 'XP').effects[0].xpGain, 3 * bonus);
  }
  assert.equal(b.slotMode, 'normal');
  for (const keepStats of [true, false]) {
    cast('Stun_3', 3);
    b.restart({ keepStats });
    assert.deepEqual(b.state.stunQueue, []);
    assert.equal(b.slotMode, 'normal');
  }
  cast('Stun_2', 2);
  b.escape();
  assert.deepEqual(b.state.stunQueue, []);
});
