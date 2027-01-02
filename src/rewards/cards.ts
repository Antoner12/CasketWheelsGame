import { weightedPool } from '../combat/slots.ts';
import type { InventoryCatalog } from '../combat/inventory.ts';

export const rewardSlots = [
  { symbol: 'XP', label: 'Опыт', glyph: '⭐', weight: 40, kind: 'xp' },
  { symbol: 'CASKET', label: 'Кровь', glyph: '⚰️', weight: 40, kind: 'bld' },
  { symbol: 'TRS', label: 'Тайник', glyph: '🔑', weight: 20, kind: 'treasure' },
] as const;
export type RewardSymbol = typeof rewardSlots[number]['symbol'];
export type RewardRoll = readonly [RewardSymbol, RewardSymbol, RewardSymbol];
export const rewardPool = weightedPool(rewardSlots);

export const treasures = [
  { symbol: 'Bld_treasure', label: 'Кровавый тайник', kind: 'bld', perLevel: 5, weight: 30 },
  { symbol: 'XP_treasure', label: 'Тайник с книгами', kind: 'xp', perLevel: 3, weight: 30 },
  { symbol: 'Trinket_treasure', label: 'Тайник с предметом', kind: 'trinkets', weight: 30 },
  { symbol: 'Gear_Treasure', label: 'Тайник с экипировкой', kind: 'items', weight: 10 },
] as const;

export function treasurePool(catalog: InventoryCatalog) {
  return weightedPool(treasures.filter(card => 'perLevel' in card || catalog[card.kind].size > 0));
}
