import type { SpinMultiplier, SpinSymbols } from './symbols.ts';

export function resolveSpin(symbols: SpinSymbols) {
  const [action, second, third] = symbols;
  let multiplier: SpinMultiplier = 1;
  if (action === second) multiplier = action === third ? 3 : 2;
  return { action, multiplier };
}
