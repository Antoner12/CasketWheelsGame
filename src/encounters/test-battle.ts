import type { CombatLocation, CombatOpponentInit, CombatPlayerInit } from '../combat/combat-system.ts';
import { inventoryCatalog, resolveAbility } from '../content/ability.ts';
import { createPlayer } from '../combat/entity.ts';
import type { Card, Library } from '../content/library.ts';
import { startingCasket } from '../session.ts';

export { resolveAbility };

export const defaults = {
  character: 'Scel1', enemy: 'Dummy', casket: startingCasket, location: 'GraveyardDebug',
};

function get<T>(entries: ReadonlyMap<string, T>, id: string): T {
  const value = entries.get(id);
  if (!value) throw Error(`Missing content ID: ${id}`);
  return value;
}

function resolvePassive(library: Library, card: Card<'characters' | 'enemies'>, caster: 'player' | 'opponent') {
  if (!card.Passive) return;
  const ability = resolveAbility(library, card.Passive.Ability, caster)!;
  return { ability, count: card.Passive.Count };
}

function effectSource(library: Library, id: string | null) {
  const ability = resolveAbility(library, id);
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
    catalog: inventoryCatalog(library),
    passive: resolvePassive(library, character, 'player'),
    characterAbility: resolveAbility(library, character.Ability, 'player'),
    casketAbility: resolveAbility(library, casket.Ability, 'player'),
  } satisfies CombatPlayerInit;
  const secondaryAbility = resolveAbility(library, enemy.Ability, 'opponent');
  if (secondaryAbility && 'mechanic' in secondaryAbility && secondaryAbility.mechanic === 'stun') {
    throw Error('Enemies cannot stun the player');
  }
  const opponent = {
    id: enemy.ID, name: enemy.Name, instrumentalName: enemy.Tvor_Name,
    xpBounty: enemy.XP_Bounty, bldBounty: enemy.Bld_Bounty,
    maxHp: enemy.Max_HP, atk: enemy.ATK, def: enemy.DEF, lck: enemy.LCK,
    passive: resolvePassive(library, enemy, 'opponent'),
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
