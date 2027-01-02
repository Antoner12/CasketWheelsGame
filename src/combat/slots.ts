import { luckConfig, slotWeights } from './symbols.ts';
import type { SlotMode, PoolSymbol } from './symbols.ts';

export interface SlotChance {
  readonly symbol: PoolSymbol;
  readonly weight: number;
  readonly probability: number;
}

export interface SlotDistribution {
  readonly mode: SlotMode;
  readonly effectiveLuck: number;
  readonly totalWeight: number;
  readonly entries: readonly SlotChance[];
}

function transferWeight(effectiveLuck: number, playerBase: number, enemyBase: number, step: number, min: number) {
  return Math.max(min - playerBase, Math.min(enemyBase - min, effectiveLuck * step));
}

export function getSlotDistribution(
  mode: SlotMode,
  playerLuck: number,
  enemyLuck: number,
  environmentalWeight: number = slotWeights.normal.ENV,
  hasCharacterAbility = false,
  swap?: { player: boolean; opponent: boolean },
): SlotDistribution {
  const effectiveLuck = playerLuck - enemyLuck;
  const normal = slotWeights.normal;
  const attack = transferWeight(effectiveLuck, normal.ATK, normal.DMG, luckConfig.attack.step, luckConfig.attack.minimum);
  const ability = transferWeight(
    effectiveLuck, normal.CASKET, normal.ENEMY_ABILITY, luckConfig.ability.step, luckConfig.ability.minimum,
  );
  const weights = mode === 'stun' ? slotWeights.stun : {
    ATK: normal.ATK + attack,
    CASKET: normal.CASKET + ability,
    ...(hasCharacterAbility ? { ABI: normal.ABI + ability } : {}),
    DMG: normal.DMG - attack,
    ENEMY_ABILITY: normal.ENEMY_ABILITY - ability,
    ENV: environmentalWeight,
  };

  // Preserve the intervals of the original draw. Only their outcomes change.
  const outcomes: Partial<Record<PoolSymbol, PoolSymbol>> = {};
  if (mode === 'normal') {
    if (swap?.player && hasCharacterAbility) {
      outcomes.ATK = 'ABI';
      outcomes.ABI = 'ATK';
    }
    if (swap?.opponent) {
      outcomes.DMG = 'ENEMY_ABILITY';
      outcomes.ENEMY_ABILITY = 'DMG';
    }
  }
  const weightedSymbols = Object.entries(weights) as [PoolSymbol, number][];
  const totalWeight = weightedSymbols.reduce((sum, [, weight]) => sum + weight, 0);
  return {
    mode,
    effectiveLuck,
    totalWeight,
    entries: weightedSymbols.map(([symbol, weight]) => ({ symbol: outcomes[symbol] ?? symbol, weight, probability: weight / totalWeight })),
  };
}

interface WeightedPool<T> {
  readonly totalWeight: number;
  readonly entries: readonly { symbol: T; weight: number }[];
}

export function weightedPool<T extends { symbol: string; weight: number }>(entries: readonly T[]) {
  return { entries, totalWeight: entries.reduce((sum, item) => sum + item.weight, 0) };
}

export function drawSymbol<T>(distribution: WeightedPool<T>, random: () => number): T {
  const sample = random();
  if (!(sample >= 0 && sample < 1)) {
    throw new RangeError('Random sample must be in [0, 1)');
  }

  let cumulativeWeight = 0;
  for (const { symbol, weight } of distribution.entries) {
    cumulativeWeight += weight;
    if (sample < cumulativeWeight / distribution.totalWeight) return symbol;
  }

  throw new RangeError('Slot distribution must cover [0, 1)');
}

export function spin<T>(distribution: WeightedPool<T>, random: () => number = Math.random): readonly [T, T, T] {
  return [drawSymbol(distribution, random), drawSymbol(distribution, random), drawSymbol(distribution, random)];
}
