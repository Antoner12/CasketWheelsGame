import type { CombatRole } from './entity.ts';

interface SlotDefinition {
  readonly probability: number;
  readonly target: CombatRole | null;
  readonly hpChange: number;
}

export const slotDefinitions = {
  ATK: { probability: 0.25, target: 'opponent', hpChange: -2 },
  DMG: { probability: 0.25, target: 'player', hpChange: -2 },
  HEAL: { probability: 0.25, target: 'player', hpChange: 1 },
  MISS: { probability: 0.25, target: null, hpChange: 0 },
} as const satisfies Record<string, SlotDefinition>;

export type SlotSymbol = keyof typeof slotDefinitions;
export type SpinSymbols = readonly [SlotSymbol, SlotSymbol, SlotSymbol];
