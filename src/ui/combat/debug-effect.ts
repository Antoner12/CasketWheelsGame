import type { EffectDefinition } from '../../combat/over-time.ts';

export function debugEffect(fields: Omit<EffectDefinition, 'id'>): EffectDefinition {
  // A different recipient, count or permanence changes the application, not the effect ID.
  const { attribute, value, frequency, unit, comboStacking, restacking, restore, ignoreDef } = fields;
  const name = fields.name.trim();
  const id = 'debug.' + JSON.stringify([name, attribute, value, frequency, unit, comboStacking, restacking, !!restore, !!ignoreDef, !!fields.ignoreShld,
    ...(typeof value !== 'number' && value.Source !== 'target' ? [fields.caster] : [])]);
  return { ...fields, name, id };
}
