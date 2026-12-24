import { luckConfig, slotWeights } from './symbols.ts';
import type { SlotMode, SlotSymbol, SpinSymbols } from './symbols.ts';

export interface SlotChance {
  readonly symbol: SlotSymbol;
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

  const weightedSymbols = Object.entries(weights) as [SlotSymbol, number][];
  const totalWeight = weightedSymbols.reduce((sum, [, weight]) => sum + weight, 0);
  return {
    mode,
    effectiveLuck,
    totalWeight,
    entries: weightedSymbols.map(([symbol, weight]) => ({ symbol, weight, probability: weight / totalWeight })),
  };
}

function drawSymbol(distribution: SlotDistribution, random: () => number): SlotSymbol {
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

export function spin(distribution: SlotDistribution, random: () => number = Math.random): SpinSymbols {
  return [drawSymbol(distribution, random), drawSymbol(distribution, random), drawSymbol(distribution, random)];
}
