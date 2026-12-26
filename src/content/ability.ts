import type { ImpactAction, StunAction, SpecialAction } from '../combat/combat-system.ts';
import { resolveTarget } from '../combat/over-time.ts';
import type { EffectDefinition } from '../combat/over-time.ts';
import type { CombatRole } from '../combat/entity.ts';
import { parameters, type Library } from './library.ts';

export type LibraryAbility = StunAction | ImpactAction | (Omit<SpecialAction, 'effects'> & { effects: () => readonly EffectDefinition[] });

export function resolveAbility(library: Library, id: string | null, caster: CombatRole): LibraryAbility | undefined {
  if (!id) return;
  const card = library.abilities.get(id);
  if (!card) throw Error(`Missing content ID: ${id}`);
  const info = { name: card.Name, icon: card.Icon };
  if (card.Type === 'Special' && card.Mechanic !== 'stun') {
    return { ...info, scaleWithCombo: card.Combo, mechanic: card.Mechanic, caster };
  }
  if (card.Type === 'Special') return {
    ...info, scaleWithCombo: card.Combo, mechanic: card.Mechanic,
    duration: card.Duration, stunSlotsMultiplier: card.StunSlotsMultiplier,
  };
  return {
    ...info,
    effects: () => card.Effects.map((e, index) => ({
      id: `${card.ID}:${index}`, name: e.Name, target: resolveTarget(caster, e.Target),
      attribute: parameters[e.Parameter], value: e.Value, frequency: e.Frequency,
      stacks: e.Stacks, unit: e.Duration_Unit, comboStacking: e.Combo_Stacking, restacking: e.Restacking,
      infinite: e.Infinite, restore: e.Restore, ignoreDef: e.Ignore_DEF,
    })),
  };
}
