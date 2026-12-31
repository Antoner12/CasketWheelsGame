import type { PoolSymbol, SpinSymbols } from './symbols.ts';
import type { Modifiers } from './turn.ts';

export interface SpinAction {
  readonly action: PoolSymbol;
  readonly reelCount: number;
  readonly multiplier: number;
}

const frenzyMultipliers = [1, 3, 5];

export function resolveSpin(symbols: SpinSymbols, { wager, frenzy }: Partial<Modifiers> = {}): SpinAction[] {
  const actions: SpinAction[] = [];
  let start = 0;
  while (start < symbols.length) {
    const action = symbols[start];
    // An empty reel has no actor, combo or multiplier.
    if (action === 'BLANK') {
      if (!frenzy) break;
      start++;
      continue;
    }
    let end = start + 1;
    while (end < symbols.length && symbols[end] === action) end += 1;
    const reelCount = end - start;
    const base = frenzy ? frenzyMultipliers[reelCount - 1] : reelCount;
    actions.push({ action, reelCount, multiplier: wager ? base * 2 : base });
    if (!frenzy) break;
    start = end;
  }
  return actions;
}
