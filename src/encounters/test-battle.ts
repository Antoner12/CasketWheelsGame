import type { CombatLocation, CombatOpponentInit, CombatPlayerInit, CombatAbility } from '../combat/combat-system.ts';
import { resolveTarget } from '../combat/over-time.ts';
import { createPlayer } from '../combat/entity.ts';
import type { CombatRole } from '../combat/entity.ts';
import type { Card, Library } from '../content/library.ts';
import { parameters } from '../content/library.ts';

export const defaults = {
  character: 'Scel1', enemy: 'Dummy', casket: 'Old_casket', location: 'GraveyardDebug',
};

function get<T>(entries: ReadonlyMap<string, T>, id: string): T {
  const value = entries.get(id);
  if (!value) throw Error(`Missing content ID: ${id}`);
  return value;
}

export function resolveAbility(library: Library, id: string | null, caster: CombatRole): CombatAbility | undefined {
  if (!id) return;
  const card = get(library.abilities, id);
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

function effectSource(library: Library, id: string | null) {
  const ability = resolveAbility(library, id, 'opponent');
  if (ability && 'mechanic' in ability) throw Error(`Unsupported effect source: ${id}`);
  return ability;
}

export function combinePlayer(character: Card<'characters'>, casket: Card<'caskets'>) {
  return createPlayer({
    id: character.ID, name: character.Name,
    str: character.STR + casket.STR, def: character.DEF + casket.DEF, lck: character.LCK + casket.LCK,
  });
}

export function testBattle(library: Library, characterId = defaults.character, enemyId = defaults.enemy, casketId = defaults.casket) {
  const character = get(library.characters, characterId);
  const enemy = get(library.enemies, enemyId);
  const casket = get(library.caskets, casketId);
  const place = get(library.locations, defaults.location);
  const player = {
    ...combinePlayer(character, casket),
    characterAbility: resolveAbility(library, character.Ability, 'player'),
    casketAbility: resolveAbility(library, casket.Ability, 'player'),
  } satisfies CombatPlayerInit;
  const secondaryAbility = resolveAbility(library, enemy.Ability, 'opponent');
  if (secondaryAbility && 'mechanic' in secondaryAbility && secondaryAbility.mechanic === 'stun') {
    throw Error('Enemies cannot stun the player');
  }
  const opponent = {
    id: enemy.ID, name: enemy.Name, instrumentalName: enemy.Tvor_Name,
    maxHp: enemy.Max_HP, atk: enemy.ATK, def: enemy.DEF, lck: enemy.LCK,
    secondaryAbility,
  } satisfies CombatOpponentInit;
  const location: CombatLocation = {
    environmentalWeight: place.Environmental_Weight, onEnvironmental: effectSource(library, place.Ability),
  };
  return {
    participants: { player, opponent }, location,
    sprites: {
      player: 'assets/characters/' + character.Sprite,
      casket: 'assets/caskets/' + casket.Sprite,
      opponent: 'assets/enemies/' + enemy.Sprite,
    },
    landscape: 'assets/locations/' + place.Sprite,
    character, enemy, casket, place,
  };
}
