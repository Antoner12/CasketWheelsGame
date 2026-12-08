import { slotDefinitions } from './symbols.ts';
import type { SlotSymbol, SpinSymbols } from './symbols.ts';

const symbols = Object.keys(slotDefinitions) as SlotSymbol[];

function drawSymbol(random: () => number): SlotSymbol {
  const sample = random();
  if (!(sample >= 0 && sample < 1)) {
    throw new RangeError('Random sample must be in [0, 1)');
  }

  let upperBound = 0;
  for (const symbol of symbols) {
    upperBound += slotDefinitions[symbol].probability;
    if (sample < upperBound) return symbol;
  }

  throw new RangeError('Slot probabilities must cover [0, 1)');
}

export function spin(random: () => number = Math.random): SpinSymbols {
  return [drawSymbol(random), drawSymbol(random), drawSymbol(random)];
}
