import type { Card } from '../content/library.ts';
import type { LibraryAbility } from '../content/ability.ts';

export const equipmentSlots = ['armor', 'weapon', 'charm'] as const;
export const trinketSlots = ['attack', 'survival', 'misc'] as const;
export type TrinketSlot = typeof trinketSlots[number];
export type InventorySlot = typeof equipmentSlots[number] | TrinketSlot;
export type Inventory = Readonly<Record<InventorySlot, string | null> & { reserve?: readonly string[] }>;

export const categories = {
  armor: 'Броня', weapon: 'Оружие', charm: 'Амулет',
  attack: 'Нападение', survival: 'Выживание', misc: 'Прочее',
} as const;

export const emptyInventory: Inventory = Object.freeze({
  armor: null, weapon: null, charm: null, attack: null, survival: null, misc: null,
});

export interface InventoryCatalog {
  readonly items: ReadonlyMap<string, Card<'items'>>;
  readonly trinkets: ReadonlyMap<string, Card<'trinkets'> & { ability: LibraryAbility }>;
}

export const emptyCatalog: InventoryCatalog = { items: new Map(), trinkets: new Map() };

export function optionsFor(catalog: InventoryCatalog, slot: InventorySlot) {
  const cards = [...catalog.items.values(), ...catalog.trinkets.values()];
  return cards.filter(card => card.Category === categories[slot]);
}

export function validateSlot(catalog: InventoryCatalog, slot: InventorySlot, id: string | null) {
  if (!Object.hasOwn(categories, slot) || (id !== null && !optionsFor(catalog, slot).some(card => card.ID === id))) {
    throw new RangeError('Invalid item for inventory slot ' + slot);
  }
}

export function assignItem(catalog: InventoryCatalog, inventory: Inventory, slot: InventorySlot, id: string | null) {
  validateSlot(catalog, slot, id);
  return inventory[slot] === id ? inventory : Object.freeze({ ...inventory, [slot]: id });
}

export function equipmentBonuses(catalog: InventoryCatalog, inventory: Inventory) {
  const totals = { def: 0, atk: 0, lck: 0 };
  const keys = { DEF: 'def', ATK: 'atk', LCK: 'lck' } as const;
  for (const slot of equipmentSlots) {
    const id = inventory[slot];
    if (id === null) continue;
    const card = catalog.items.get(id);
    if (!card || card.Category !== categories[slot]) throw new RangeError('Invalid equipment in ' + slot);
    totals[keys[card.Stat]] += card.Stat_gain;
  }
  return Object.freeze(totals);
}

// Fill free slots first. Keep duplicates and conflicting drops without replacing the loadout.
export function receiveItem(catalog: InventoryCatalog, inventory: Inventory, id: string): Inventory {
  const card = catalog.items.get(id) ?? catalog.trinkets.get(id);
  const slot = [...equipmentSlots, ...trinketSlots].find(key => categories[key] === card?.Category);
  if (!slot) throw new RangeError('Unknown item ' + id);
  if (inventory[slot] === null) return assignItem(catalog, inventory, slot, id);
  return Object.freeze({ ...inventory, reserve: Object.freeze([...(inventory.reserve ?? []), id]) });
}
