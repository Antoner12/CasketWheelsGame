import type { SlotSymbol, SpinMultiplier, SpinSymbols } from './symbols.ts';

export function forceSpin(
  available: readonly SlotSymbol[],
  symbol: SlotSymbol,
  multiplier: SpinMultiplier,
): SpinSymbols {
  if (!available.includes(symbol)) {
    throw new RangeError('Forced symbol is outside the current slot set');
  }

  if (multiplier === 3) return [symbol, symbol, symbol];
  const different = available.find((candidate) => candidate !== symbol);
  if (!different) throw new RangeError('Forced sequence needs a different symbol');
  return [symbol, multiplier === 2 ? symbol : different, different];
}
