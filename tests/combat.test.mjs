import assert from 'node:assert/strict';
import test from 'node:test';
import { CombatSystem } from '../src/combat/combat-system.ts';
import { createCombatEntity } from '../src/combat/entity.ts';
import { spin } from '../src/combat/slots.ts';
import { resolveSpin } from '../src/combat/spin-rules.ts';
import { createTestBattle } from '../src/encounters/test-battle.ts';

test('builds the test encounter with two independent 10 HP entities', () => {
  const battle = createTestBattle();
  assert.deepEqual(battle.state, {
    player: { id: 'casket', name: 'Casket', maxHp: 10, currentHp: 10 },
    opponent: { id: 'entity-1', name: 'Entity 1', maxHp: 10, currentHp: 10 },
    status: 'ongoing',
  });

  battle.applySpin(['ATK', 'ATK', 'ATK']);
  assert.equal(createTestBattle().state.opponent.currentHp, 10);
});

test('draws each reel independently using equal probability intervals', () => {
  for (const [sample, symbol] of [
    [0, 'ATK'], [0.249999, 'ATK'],
    [0.25, 'DMG'], [0.499999, 'DMG'],
    [0.5, 'HEAL'], [0.749999, 'HEAL'],
    [0.75, 'MISS'], [0.999999, 'MISS'],
  ]) {
    assert.deepEqual(spin(() => sample), [symbol, symbol, symbol]);
  }

  const samples = [0.1, 0.6, 0.9];
  let draws = 0;
  assert.deepEqual(spin(() => samples[draws++]), ['ATK', 'HEAL', 'MISS']);
  assert.equal(draws, 3);
});

const examples = [
  [['ATK', 'HEAL', 'HEAL'], 1, 'opponent', -2],
  [['ATK', 'HEAL', 'ATK'], 1, 'opponent', -2],
  [['ATK', 'ATK', 'HEAL'], 2, 'opponent', -4],
  [['ATK', 'ATK', 'ATK'], 3, 'opponent', -6],
  [['DMG', 'DMG', 'ATK'], 2, 'player', -4],
  [['HEAL', 'HEAL', 'HEAL'], 3, 'player', 3],
  [['MISS', 'ATK', 'ATK'], 1, null, 0],
  [['MISS', 'MISS', 'MISS'], 3, null, 0],
];

for (const [symbols, multiplier, target, hpChange] of examples) {
  test(`resolves ${symbols.join(' / ')} using the matching prefix`, () => {
    const action = symbols[0];
    assert.deepEqual(resolveSpin(symbols), { action, multiplier, target, hpChange });

    const battle = new CombatSystem(
      { id: 'p', name: 'Any player', maxHp: 20, currentHp: 10 },
      { id: 'o', name: 'Any opponent', maxHp: 30, currentHp: 15 },
    );
    const targetId = target === null ? null : battle.state[target].id;
    assert.deepEqual(battle.applySpin(symbols), {
      symbols,
      action,
      multiplier,
      hpChange,
      targetId,
      status: 'ongoing',
    });
    assert.equal(battle.state.player.currentHp, 10 + (target === 'player' ? hpChange : 0));
    assert.equal(battle.state.opponent.currentHp, 15 + (target === 'opponent' ? hpChange : 0));
  });
}

test('clamps healing and reports only HP actually restored', () => {
  const battle = new CombatSystem(
    { id: 'p', name: 'Player', maxHp: 10, currentHp: 9 },
    { id: 'o', name: 'Opponent', maxHp: 12 },
  );

  const heal = ['HEAL', 'HEAL', 'HEAL'];
  assert.equal(battle.applySpin(heal).hpChange, 1);
  assert.equal(battle.state.player.currentHp, 10);
  assert.deepEqual(battle.applySpin(heal), {
    symbols: heal,
    action: 'HEAL',
    multiplier: 3,
    hpChange: 0,
    targetId: 'p',
    status: 'ongoing',
  });
});

for (const [symbol, role, status] of [
  ['ATK', 'opponent', 'victory'],
  ['DMG', 'player', 'defeat'],
]) {
  test(`reports ${status}, clamps overkill and locks the combat until restart`, () => {
    const battle = createTestBattle();
    const damage = [symbol, symbol, symbol];
    assert.equal(battle.applySpin(damage).hpChange, -6);
    const finalTurn = battle.applySpin(damage);
    assert.equal(finalTurn.hpChange, -4);
    assert.equal(finalTurn.status, status);
    assert.equal(battle.state[role].currentHp, 0);

    const finishedState = battle.state;
    const finishedHistory = battle.history;
    assert.equal(battle.applySpin(['HEAL', 'HEAL', 'HEAL']), null);
    assert.equal(battle.state, finishedState);
    assert.equal(battle.history, finishedHistory);

    battle.restoreHealth(role);
    assert.equal(battle.state[role].currentHp, 10);
    assert.equal(battle.state.status, status);
    assert.equal(battle.applySpin(damage), null);

    battle.restart();
    assert.equal(battle.state.status, 'ongoing');
    assert.equal(battle.state.player.currentHp, 10);
    assert.equal(battle.state.opponent.currentHp, 10);
    assert.deepEqual(battle.history, []);
    assert.equal(battle.applySpin(damage).hpChange, -6);
  });
}

test('restores either participant independently and keeps the last three spins', () => {
  const battle = createTestBattle();
  battle.applySpin(['MISS', 'MISS', 'MISS']);
  const damage = battle.applySpin(['DMG', 'DMG', 'MISS']);
  const attack = battle.applySpin(['ATK', 'ATK', 'MISS']);
  const miss = battle.applySpin(['MISS', 'ATK', 'ATK']);
  assert.deepEqual(battle.history, [damage, attack, miss]);

  battle.restoreHealth('opponent');
  assert.equal(battle.state.opponent.currentHp, 10);
  assert.equal(battle.state.player.currentHp, 6);
  battle.restoreHealth('player');
  assert.equal(battle.state.player.currentHp, 10);
  assert.deepEqual(battle.history, [damage, attack, miss]);
});

test('normalizes initial HP and creates a battle from caller-owned records', () => {
  const player = { id: 'p', name: 'Player', maxHp: 5, currentHp: 8 };
  const opponent = { id: 'o', name: 'Opponent', maxHp: 19, currentHp: -2 };
  const battle = new CombatSystem(player, opponent);
  assert.equal(battle.state.player.currentHp, 5);
  assert.equal(battle.state.opponent.currentHp, 0);
  assert.equal(battle.state.status, 'victory');
  player.currentHp = 1;
  assert.equal(battle.state.player.currentHp, 5);

  battle.restart();
  assert.equal(battle.state.player.currentHp, 5);
  assert.equal(battle.state.opponent.currentHp, 19);
  assert.equal(battle.state.status, 'ongoing');
});

test('copies the roll and keeps published snapshots immutable', () => {
  const battle = createTestBattle();
  const original = battle.state;
  const symbols = ['ATK', 'MISS', 'ATK'];
  const result = battle.applySpin(symbols);
  symbols[0] = 'HEAL';
  assert.deepEqual(result.symbols, ['ATK', 'MISS', 'ATK']);
  assert.equal(original.opponent.currentHp, 10);
  assert.ok(Object.isFrozen(battle.history));
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.symbols));
});

test('rejects invalid entity HP and duplicate participant IDs', () => {
  assert.throws(() => createCombatEntity({ id: 'a', name: 'A', maxHp: 0 }), RangeError);
  assert.throws(() => createCombatEntity({ id: 'a', name: 'A', maxHp: 10, currentHp: NaN }), RangeError);
  const entity = { id: 'a', name: 'A', maxHp: 10 };
  assert.throws(() => new CombatSystem(entity, entity), /unique IDs/);
});
