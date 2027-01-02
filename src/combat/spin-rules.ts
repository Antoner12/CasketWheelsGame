import type { PoolSymbol, SpinSymbols } from './symbols.ts';
import type { Modifiers } from './turn.ts';

export interface SpinAction<T extends string = PoolSymbol> {
  readonly action: T;
  readonly reelCount: number;
  readonly multiplier: number;
}

const frenzyMultipliers = [1, 3, 5];

export function resolveSpin(symbols: SpinSymbols, { wager, frenzy }: Partial<Modifiers> = {}): SpinAction[] {
  return resolveGroups(symbols, { wager, frenzy });
}

export function resolveGroups<T extends string>(symbols: readonly [T, T, T], { wager, frenzy }: Partial<Modifiers> = {}) {
  const actions: SpinAction<Exclude<T, 'BLANK'>>[] = [];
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
    actions.push({ action: action as Exclude<T, 'BLANK'>, reelCount, multiplier: wager ? base * 2 : base });
    if (!frenzy) break;
    start = end;
  }
  return actions;
}
