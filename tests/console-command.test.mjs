import test from 'node:test';
import assert from 'node:assert/strict';
import { isDebuggerCommand } from '../src/ui/combat/console-command.ts';

test('ComDeb accepts mixed case and trailing spaces up to 32 characters', () => {
  for (const command of ['ComDeb', 'cOMDEB  ', 'comdeb'.padEnd(32)]) {
    assert.equal(isDebuggerCommand(command), true);
  }
});

test('the console ignores empty, unknown, malformed and oversized commands', () => {
  for (const command of ['', ' ', 'deb', ' ComDeb', 'Com Deb', 'comdebug', 'comdeb'.padEnd(33)]) {
    assert.equal(isDebuggerCommand(command), false);
  }
});
