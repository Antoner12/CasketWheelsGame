import type { CombatRole } from '../../combat/entity.ts';
import { forceSpin } from '../../combat/forced-spin.ts';
import type { SpinSymbols } from '../../combat/symbols.ts';
import type { TurnInfo } from '../../combat/turn.ts';

export const commandLimit = 32;

export const commands = {
  ComDeb: 'Показать или скрыть дебаггер',
  WWCD: 'УанШот от игрока',
  GameOver: 'УанШот от врага',
  '1up': 'Начислить 10 XP',
  Rewind: 'Вернуть бой к началу',
  DoNothing: 'Крутить три пустышки',
} as const;

export type BattleCommand = keyof typeof commands;
const names = Object.keys(commands) as BattleCommand[];

export function parseCommand(input: string) {
  if (input.length > commandLimit) return;
  const normalized = input.trimEnd().toLowerCase();
  return names.find(name => name.toLowerCase() === normalized);
}

export function commandAvailable(command: BattleCommand, turn: TurnInfo) {
  return turn.canStart || (turn.canEditStats && (command === 'ComDeb' || command === 'Rewind'));
}

interface CommandActions {
  toggleDebugger: () => void;
  cast: (id: string, caster: CombatRole) => void;
  grantResource: (key: 'xp', amount: number) => void;
  rewind: () => void;
  force: (symbols: SpinSymbols) => void;
}

export function bindCommands(actions: CommandActions): Record<BattleCommand, () => void> {
  return {
    ComDeb: actions.toggleDebugger,
    WWCD: () => actions.cast('OneShot', 'player'),
    GameOver: () => actions.cast('OneShot', 'opponent'),
    '1up': () => actions.grantResource('xp', 10),
    Rewind: actions.rewind,
    DoNothing: () => actions.force(forceSpin(['BLANK'], 'BLANK', 3)),
  };
}
