import { categories, equipmentSlots, trinketSlots } from '../combat/inventory.ts';
import { cleanseKinds, impactKinds } from '../combat/impacts.ts';
import type { Attribute } from '../combat/battle-stats.ts';
import { parseValue, supportsValue } from '../combat/effect-value.ts';
import { resolveTarget, restackingModes } from '../combat/over-time.ts';
import { MAX_STRENGTH } from '../combat/entity.ts';

type Row = Record<string, unknown>;
export const parameters = {
  SHLD: 'shld', HP: 'currentHp', ATK: 'atk', DEF: 'def', LCK: 'lck', XP: 'xp', BLD: 'bld',
} as const satisfies Record<string, Attribute>;

function row(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected an object');
  return value as Row;
}

function text(data: Row, key: string) {
  const value = data[key];
  if (typeof value !== 'string' || !value.trim() || value !== value.trim()) throw Error(key);
  return value;
}

function optional(data: Row, key: string) {
  return data[key] === null ? null : text(data, key);
}

function integer(data: Row, key: string, min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER) {
  const value = data[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) throw Error(key);
  return value;
}

function flag(data: Row, key: string) {
  const value = data[key];
  if (typeof value !== 'boolean') throw Error(key);
  return value;
}

function choice<T extends string>(data: Row, key: string, choices: readonly T[]): T {
  const value = text(data, key);
  const match = choices.find((v) => v === value);
  if (!match) throw Error(key);
  return match;
}

function sprite(data: Row) {
  const file = text(data, 'Sprite');
  if (!/^[^/\\?#%]+\.png$/i.test(file)) throw Error('Sprite');
  return file;
}

function effect(input: unknown) {
  const e = row(input);
  const Target = choice(e, 'Target', ['self', 'opponent', 'both']);
  const Parameter = choice(e, 'Parameter', Object.keys(parameters) as (keyof typeof parameters)[]);
  const Value = parseValue(e.Value);
  const Frequency = choice(e, 'Frequency', ['once', 'everyUnit']);
  const Stacks = integer(e, 'Stacks', 1);
  const Duration_Unit = choice(e, 'Duration_Unit', ['turn', 'attack']);
  const Restacking = choice(e, 'Restacking', restackingModes);
  const Infinite = flag(e, 'Infinite');
  const Restore = flag(e, 'Restore');
  const Ignore_DEF = flag(e, 'Ignore_DEF');
  const Ignore_SHLD = 'Ignore_SHLD' in e ? flag(e, 'Ignore_SHLD') : false;
  if (Ignore_SHLD && (Parameter !== 'HP' || (typeof Value === 'number' && Value >= 0))) throw Error('Ignore_SHLD');
  if (Ignore_DEF && (Parameter !== 'HP' || (typeof Value === 'number' && Value >= 0))) throw Error('Ignore_DEF');
  return { Name: text(e, 'Name'), Target, Parameter, Value, Frequency, Stacks, Duration_Unit, Combo_Stacking: flag(e, 'Combo_Stacking'), Restacking, Infinite, Restore, Ignore_DEF, Ignore_SHLD };
}

function ability(data: Row) {
  const Icon = text(data, 'Icon');
  const description: { Description?: string } = 'Description' in data ? { Description: text(data, 'Description') } : {};
  const Type = choice(data, 'Type', ['Special', 'SMP']);
  if (Type === 'Special') {
    const Mechanic = choice(data, 'Mechanic', ['stun', ...impactKinds, ...cleanseKinds]);
    if ((Mechanic === 'SelfCleanse' || Mechanic === 'Cleanse' || Mechanic === 'AbiSwap') && flag(data, 'Combo')) throw Error('Combo');
    if (Mechanic !== 'stun') return { ...description, Icon, Type, Combo: flag(data, 'Combo'), Mechanic };
    return {
      ...description, Icon, Type, Combo: flag(data, 'Combo'), Mechanic,
      Duration: integer(data, 'Duration', 1), StunSlotsMultiplier: integer(data, 'StunSlotsMultiplier', 1),
    };
  }
  if (!Array.isArray(data.Effects) || !data.Effects.length) throw Error('Effects');
  return { ...description, Icon, Type, Effects: data.Effects.map(effect) };
}

function base(data: Row) {
  return { Sprite: sprite(data), Ability: optional(data, 'Ability'), Flavor_Text: text(data, 'Flavor_Text') };
}

function passive(data: Row) {
  if (data.Passive == null) return null;
  const entry = row(data.Passive);
  return Object.freeze({ Ability: text(entry, 'Ability'), Count: integer(entry, 'Count', 1) });
}

const parsers = {
  abilities: ability,
  characters: (d: Row) => ({
    ...base(d), Passive: passive(d), Type: text(d, 'Type'), Special_Name: text(d, 'Special_Name'),
    STR: integer(d, 'STR', 1, MAX_STRENGTH), DEF: integer(d, 'DEF', 0), LCK: integer(d, 'LCK'),
  }),
  caskets: (d: Row) => ({
    ...base(d), Special_Name: optional(d, 'Special_Name'),
    STR: integer(d, 'STR'), DEF: integer(d, 'DEF'), LCK: integer(d, 'LCK'),
  }),
  enemies: (d: Row) => ({
    ...base(d), Passive: passive(d), Tvor_Name: text(d, 'Tvor_Name'), XP_Bounty: integer(d, 'XP_Bounty', 0),
    Bld_Bounty: integer(d, 'Bld_Bounty' in d ? 'Bld_Bounty' : 'BLD_Bounty', 0), Max_HP: integer(d, 'Max_HP', 1),
    ATK: integer(d, 'ATK', 0), DEF: integer(d, 'DEF', 0), LCK: integer(d, 'LCK'),
  }),
  locations: (d: Row) => ({
    Sprite: sprite(d), Ability: optional(d, 'Ability'), Music: optional(d, 'Music'),
    Environmental_Weight: integer(d, 'Environmental_Weight', 0),
  }),
  trinkets: (d: Row) => ({
    Category: choice(d, 'Category', trinketSlots.map(slot => categories[slot])),
    Effect: text(d, 'Effect'), Ability: text(d, 'Ability'), Sprite: sprite(d), Flavor_Text: text(d, 'Flavor_Text'),
  }),
  items: (d: Row) => ({
    Category: choice(d, 'Category', equipmentSlots.map(slot => categories[slot])),
    Stat: choice(d, 'Stat', ['DEF', 'ATK', 'LCK'] as const),
    Stat_gain: integer(d, 'Stat_gain'), Sprite: d.Sprite === null ? null : sprite(d),
    Ability: optional(d, 'Ability'), Flavor_Text: text(d, 'Flavor_Text'),
  }),
};

export type Category = keyof typeof parsers;
export type Card<K extends Category> = Readonly<{ ID: string; Name: string } & ReturnType<typeof parsers[K]>>;
export type Library = { [K in Category]: ReadonlyMap<string, Card<K>> };

export function loadLibrary(files: Record<string, unknown>): Library {
  function cards<T>(category: Category, parse: (data: Row) => T) {
    const entries = new Map<string, Readonly<{ ID: string; Name: string } & T>>();
    for (const [file, input] of Object.entries(files)) {
      if (file.split('/').at(-2) !== category) continue;
      try {
        const data = row(input);
        const ID = text(data, 'ID');
        if (entries.has(ID)) throw Error('Duplicate ID ' + ID);
        entries.set(ID, Object.freeze({ ID, Name: text(data, 'Name'), ...parse(data) }));
      } catch (error) {
        throw Error(`${file} — ${error}`);
      }
    }
    return entries;
  }
  const library: Library = {
    abilities: cards('abilities', parsers.abilities),
    characters: cards('characters', parsers.characters),
    caskets: cards('caskets', parsers.caskets),
    enemies: cards('enemies', parsers.enemies),
    locations: cards('locations', parsers.locations),
    items: cards('items', parsers.items),
    trinkets: cards('trinkets', parsers.trinkets),
  };
  for (const id of library.characters.keys()) {
    if (library.enemies.has(id)) throw Error('Duplicate participant ID ' + id);
  }
  for (const kind of ['characters', 'caskets', 'enemies', 'locations', 'items', 'trinkets'] as const) {
    for (const entry of library[kind].values()) {
      const ids = [entry.Ability];
      if ('Passive' in entry && entry.Passive) ids.push(entry.Passive.Ability);
      for (const id of ids) {
        if (!id) continue;
        const source = library.abilities.get(id);
        if (!source) throw Error(`${entry.ID} — unknown ability ${id}`);
        if (kind === 'items') continue;
        if (source.Type === 'Special' && kind === 'locations') throw Error(`${entry.ID} — location has no caster`);
        if (source.Type === 'Special' && source.Mechanic === 'stun' && kind === 'enemies') throw Error(`${entry.ID} — stun requires a casket or character`);
        if (source.Type === 'SMP') for (const e of source.Effects) {
          if (kind === 'locations' && e.Target !== 'both') throw Error(`${entry.ID} — location has no caster`);
          const caster = kind === 'locations' ? undefined : kind === 'enemies' ? 'opponent' : 'player';
          if (!supportsValue(e.Value, caster, resolveTarget(caster ?? 'player', e.Target))) {
            throw Error(`${entry.ID} — unavailable Value source`);
          }
          const playerOnly = kind === 'enemies' ? e.Target === 'opponent' : e.Target === 'self';
          if (!playerOnly && ['XP', 'BLD'].includes(e.Parameter)) throw Error(`${entry.ID} — ${e.Parameter}`);
        }
      }
    }
  }
  return library;
}
