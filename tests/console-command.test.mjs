import test from 'node:test';
import assert from 'node:assert/strict';
import { bindCommands, commandAvailable, commands, parseCommand } from '../src/ui/combat/console-command.ts';
import { resolveAbility } from '../src/content/ability.ts';
import { PlayerProgress } from '../src/progression.ts';
import { symbolsByMode } from '../src/combat/symbols.ts';
import { resolveSpin } from '../src/combat/spin-rules.ts';
import { getSlotDistribution } from '../src/combat/slots.ts';
import { createTestBattle, library, testCombatants } from './library.mjs';

const ability = (id, caster = 'player') => resolveAbility(library, id, caster);
const blanks = ['BLANK', 'BLANK', 'BLANK'];

function setup(battle = createTestBattle(), progress = new PlayerProgress(library)) {
  const { rewind } = progress.beginEncounter(battle);
  let visible = true;
  const handlers = bindCommands({
    toggleDebugger: () => { visible = !visible; },
    cast: (id, role) => battle.castAbility(ability(id, role)),
    grantResource: (key, amount) => battle.grantResource(key, amount),
    force: symbols => battle.startSpin(symbols, { forced: true }),
    rewind,
  });
  const run = text => {
    const command = parseCommand(text);
    if (!command || !commandAvailable(command, battle.turn)) return false;
    handlers[command]();
    return true;
  };
  return { battle, progress, run, rewind, visible: () => visible };
}

function finish(b) {
  b.reelStopped(2);
  b.reelStopped(3);
  const result = b.acceptSpin();
  b.completeTurn();
  b.prepareTurn();
  return result;
}

test('commands accept mixed case and trailing spaces up to 32 characters', () => {
  for (const name of Object.keys(commands)) {
    assert.equal(parseCommand(name.toUpperCase().padEnd(32)), name);
    assert.equal(parseCommand(name.toLowerCase()), name);
  }
  const { run, visible } = setup();
  assert.ok(run('cOMDEB  '));
  assert.equal(visible(), false);
  assert.ok(run('ComDeb'));
  assert.equal(visible(), true);
});

test('the console ignores empty, unknown, malformed and oversized commands', () => {
  for (const command of ['', ' ', 'deb', ' ComDeb', 'Com Deb', 'comdebug', 'comdeb'.padEnd(33), '1up 10', '__proto__']) {
    assert.equal(parseCommand(command), undefined);
  }
});

test('WWCD casts a single fixed Max_HP hit through armor and shields and grants the configured victory rewards', () => {
  const { battle: b, run } = setup(createTestBattle('Scel1', 'StrDummy'));
  b.updateOpponent({ maxHp: 600, currentHp: 400, def: 999 });
  assert.equal(b.state.opponent.shld, 2);
  assert.ok(run('WWCD'));
  assert.equal(b.state.status, 'victory');
  assert.deepEqual([b.state.player.xp, b.state.player.bld], [10, 100]);
  assert.equal(b.state.player.availableStatPoints, 1);
  for (const blocked of ['WWCD', 'GameOver', '1up', 'DoNothing']) assert.equal(run(blocked), false);
  assert.equal(b.state.player.xp, 10);
  assert.ok(run('Rewind'));
  assert.equal(b.state.opponent.maxHp, 500);
  assert.equal(b.state.player.xp, 0);
});

test('GameOver uses the current player maximum without combo scaling and grants no bounty', () => {
  const { battle: b, run } = setup(createTestBattle('ElderScel'));
  b.updatePlayer({ str: 120, currentHp: 600 });
  assert.ok(b.state.player.shld > 0);
  assert.ok(run('GameOver'));
  assert.equal(b.state.status, 'defeat');
  assert.equal(b.state.player.currentHp, 0);
  assert.equal(b.state.player.xp, 0);
  assert.equal(b.state.player.bld, 0);
  assert.ok(run('Rewind'));
  const [event] = b.castAbility(ability('OneShot', 'opponent'), 3);
  assert.deepEqual([event.effect.value, event.effect.stacks, event.hpChange], [-500, 1, -500]);
});

test('OneShot respects Reflection and leaves the original ability equipped', () => {
  const { battle: b, run } = setup(createTestBattle('ElderScel'));
  b.castAbility(ability('Reflection', 'opponent'));
  assert.ok(run('WWCD'));
  assert.equal(b.state.status, 'ongoing');
  assert.equal(b.state.opponent.currentHp, 10);
  assert.equal(b.state.player.shld, 0);
  assert.equal(b.state.impacts.opponent.Reflection, 0);
  b.startSpin(['ABI', 'ENV', 'ATK']);
  finish(b);
  assert.equal(b.state.player.shld, 3);
});

test('1up preserves XP remainder and uses the ordinary stat choice and level reward', () => {
  const { battle: b, run, progress } = setup();
  b.updatePlayer({ xp: 7 });
  assert.ok(run('1up'));
  assert.deepEqual([b.state.player.xp, b.state.player.level, b.state.player.availableStatPoints], [17, 2, 1]);
  progress.allocate('def', b);
  assert.equal(b.state.player.shld, 3);
  assert.equal(progress.prepare(testCombatants.player).def, 2);
  assert.ok(run('Rewind'));
  assert.deepEqual(progress.prepare(testCombatants.player), testCombatants.player);
});

test('Rewind restores applied grants, finite stacks, HP, modes, progress and history without re-casting', () => {
  const p = new PlayerProgress(library);
  for (const [id, count] of [['Stun_3', 2], ['LVLUP_LCK', 2], ['GhostShld', 2], ['GraveMiasm', 2], ['Echo', 1]]) {
    p.deferred.add(ability(id), count);
  }
  const { battle: b, run } = setup(createTestBattle('Scel1', 'Dummy', 'Old_casket', p.deferred), p);
  const start = structuredClone(b.state);
  assert.equal(start.player.shld, 6);
  assert.equal(start.player.lck, 6);
  for (let i = 0; i < 3; i++) {
    b.toggleDebugModifier('frenzy');
    b.toggleDebugModifier('wager');
    assert.ok(run('DoNothing'));
    assert.equal(finish(b).effects.length, 0);
    assert.equal(b.state.opponent.currentHp, 6);
    b.updatePlayer({ xp: 5, bld: 150 });
    assert.ok(run('WWCD'));
    p.allocate('lck', b);
    assert.equal(p.deferred.entries.length, 1);
    assert.ok(run('Rewind'));
    assert.deepEqual(b.state, start);
    assert.equal(p.deferred.entries.length, 0);
    assert.deepEqual(p.prepare(testCombatants.player), testCombatants.player);
    assert.equal(b.turn.canStart, true);
    assert.equal(b.turn.rerollCount, 0);
    assert.deepEqual(b.history, []);
  }
});

test('no commands run mid-roll, restoring the checkpoint also invalidates pending spins and rerolls', () => {
  const { battle: b, run, rewind } = setup();
  b.updatePlayer({ bld: 100 });
  b.activate('wager');
  assert.ok(run('DoNothing'));
  b.reelStopped(2);
  assert.ok(b.reroll(['ATK', 'ATK', 'ATK']));
  for (const command of Object.keys(commands)) assert.equal(run(command), false);
  rewind();
  b.reelStopped(3);
  assert.equal(b.acceptSpin(), null);
  assert.equal(b.turn.rerollCount, 0);
  assert.equal(b.turn.wager.status, 'unaffordable');
  assert.equal(b.state.player.bld, 0);
  assert.equal(b.state.opponent.currentHp, 10);
});

test('BLANK has no group or probability, and cannot be mixed into rolls or rerolls', () => {
  for (const mode of ['normal', 'stun']) {
    assert.ok(!symbolsByMode[mode].includes('BLANK'));
    for (const lck of [-500, 0, 500]) {
      const pool = getSlotDistribution(mode, lck, 0, 50, true);
      assert.ok(pool.entries.every(e => e.symbol !== 'BLANK'));
    }
  }
  for (const frenzy of [false, true]) {
    for (const wager of [false, true]) assert.deepEqual(resolveSpin(blanks, { wager, frenzy }), []);
  }
  const b = createTestBattle();
  assert.throws(() => b.startSpin(blanks), RangeError);
  assert.throws(() => b.startSpin(['BLANK', 'BLANK', 'ENV'], { forced: true }), RangeError);
  b.updatePlayer({ bld: 50 });
  b.startSpin(['DMG', 'DMG', 'ATK']);
  b.reelStopped(2);
  assert.throws(() => b.reroll(blanks), RangeError);
});

test('DoNothing advances the turn and stun once, preserves attack clocks and does not trigger Echo or Cancel', () => {
  const p = new PlayerProgress(library);
  p.deferred.add(ability('Stun_2'));
  p.deferred.add(ability('GraveMiasm'), 2);
  p.deferred.add(ability('AtkBoost'));
  p.deferred.add(ability('Echo'));
  p.deferred.add(ability('Cancel', 'opponent'));
  const { battle: b, run } = setup(createTestBattle('Scel1', 'Dummy', 'Old_casket', p.deferred), p);
  const impacts = b.state.impacts;
  for (const [mode, hp] of [['stun', 6], ['normal', 4]]) {
    assert.equal(b.slotMode, mode);
    assert.ok(run('DoNothing'));
    assert.equal(b.turn.phase, 'spinning');
    const result = finish(b);
    assert.deepEqual(result.symbols, blanks);
    assert.deepEqual(result.effects, []);
    assert.deepEqual(result.applications, []);
    assert.equal(b.state.opponent.currentHp, hp);
    assert.equal(b.state.player.atk, 4);
    assert.deepEqual(b.state.impacts, impacts);
    assert.equal(b.state.stunSpinsRemaining, 0);
  }
  assert.equal(b.history.length, 2);
});
