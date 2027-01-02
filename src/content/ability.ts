import type { InventoryCatalog } from '../combat/inventory.ts';
import type { ImpactAction, StunAction, SpecialAction } from '../combat/combat-system.ts';
import { supportsValue } from '../combat/effect-value.ts';
import { resolveTarget } from '../combat/over-time.ts';
import type { EffectDefinition } from '../combat/over-time.ts';
import type { CombatRole } from '../combat/entity.ts';
import { parameters, type Card, type Library } from './library.ts';

export type LibraryAbility = StunAction | ImpactAction | (Omit<SpecialAction, 'effects'> & { effects: () => readonly EffectDefinition[] });

export function canCast(card: Card<'abilities'>, caster?: CombatRole) {
  if (card.Type === 'Special') return !!caster && (card.Mechanic !== 'stun' || caster === 'player');
  return card.Effects.every(e => {
    if (!caster && e.Target !== 'both') return false;
    const target = resolveTarget(caster ?? 'player', e.Target);
    return supportsValue(e.Value, caster, target) && (target === 'player' || !['XP', 'BLD'].includes(e.Parameter));
  });
}

export function resolveAbility(library: Library, id: string | null, caster?: CombatRole): LibraryAbility | undefined {
  if (!id) return;
  const card = library.abilities.get(id);
  if (!card) throw Error(`Missing content ID: ${id}`);
  if (!canCast(card, caster)) throw Error(`Invalid caster for ${id}`);
  const info = { name: card.Name, icon: card.Icon };
  if (card.Type === 'Special' && card.Mechanic !== 'stun') {
    return { ...info, scaleWithCombo: card.Combo, mechanic: card.Mechanic, caster: caster! };
  }
  if (card.Type === 'Special') return {
    ...info, scaleWithCombo: card.Combo, mechanic: card.Mechanic,
    duration: card.Duration, stunSlotsMultiplier: card.StunSlotsMultiplier,
  };
  return {
    ...info,
    effects: () => card.Effects.map((e, index) => ({
      id: `${card.ID}:${index}` + (typeof e.Value !== 'number' && e.Value.Source !== 'target' && e.Target === 'both' ? ':' + caster : ''),
      name: e.Name, target: resolveTarget(caster ?? 'player', e.Target),
      ...(typeof e.Value !== 'number' && e.Value.Source !== 'target' && { caster }),
      attribute: parameters[e.Parameter], value: e.Value, frequency: e.Frequency,
      stacks: e.Stacks, unit: e.Duration_Unit, comboStacking: e.Combo_Stacking, restacking: e.Restacking,
      infinite: e.Infinite, restore: e.Restore, ignoreDef: e.Ignore_DEF, ignoreShld: e.Ignore_SHLD,
    })),
  };
}

// Resolve the source once for this encounter. The player's inventory contains only IDs.
export function inventoryCatalog(library: Library): InventoryCatalog {
  const trinkets = new Map([...library.trinkets].map(([id, card]) => {
    const source = resolveAbility(library, card.Ability, 'player')!;
    const ability = 'effects' in source ? {
      ...source, effects: () => source.effects().map(effect => ({ ...effect, name: card.Name })),
    } : source;
    return [id, Object.freeze({ ...card, ability })] as const;
  }));
  return { items: library.items, trinkets };
}
