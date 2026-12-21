import type { SlotSymbol, SpinSymbols } from './symbols.ts';
import type { Modifiers } from './turn.ts';

export interface SpinAction {
  readonly action: SlotSymbol;
  readonly reelCount: number;
  readonly multiplier: number;
}

const frenzyMultipliers = [1, 3, 5];
export function repeatsWithWager(action: SlotSymbol) {
  return action === 'ENV' || action === 'ENEMY_ABILITY';
}

export function resolveSpin(symbols: SpinSymbols, { wager, frenzy }: Partial<Modifiers> = {}): SpinAction[] {
  const actions: SpinAction[] = [];
  let start = 0;
  while (start < symbols.length) {
    const action = symbols[start];
    let end = start + 1;
    while (end < symbols.length && symbols[end] === action) end += 1;
    const reelCount = end - start;
    const base = frenzy ? frenzyMultipliers[reelCount - 1] : reelCount;
    // Special sources execute twice under Wager, with the original combo.
    actions.push({ action, reelCount, multiplier: wager && !repeatsWithWager(action) ? base * 2 : base });
    if (!frenzy) break;
    start = end;
  }
  return actions;
}
