import { slotDefinitions } from './symbols.ts';
import type { SpinSymbols } from './symbols.ts';

export function resolveSpin(symbols: SpinSymbols) {
  const [action, ...remainingSymbols] = symbols;
  let multiplier = 1;

  for (const symbol of remainingSymbols) {
    if (symbol !== action) break;
    multiplier += 1;
  }

  const { target, hpChange } = slotDefinitions[action];
  return { action, multiplier, target, hpChange: hpChange * multiplier };
}
