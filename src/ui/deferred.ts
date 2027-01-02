import type { DeferredEffects } from '../combat/deferred.ts';
import { impactTarget } from '../combat/impacts.ts';
import { magnitude, type EffectDefinition } from '../combat/over-time.ts';
import { attributes, signed, valueText } from './combat/effect-labels.ts';

const plural = new Intl.PluralRules('ru');
function duration(n: number, attack: boolean) {
  const form = plural.select(n);
  const words = attack ? ['атака', 'атаки', 'атак'] : ['ход', 'хода', 'ходов'];
  return n + ' ' + words[form === 'one' ? 0 : form === 'few' ? 1 : 2];
}

export function deferredRows(queue: DeferredEffects) {
  const groups = new Map<string, { target: string; count: number; name: string; effect?: EffectDefinition }>();
  function add(target: string, id: string, count: number, name: string, effect?: EffectDefinition) {
    const key = target + ':' + id;
    const previous = groups.get(key);
    groups.set(key, { target, count: id === 'AbiSwap' ? 1 : count + (previous?.count ?? 0), name, effect });
  }
  for (const { ability, count } of queue.entries) {
    if ('effects' in ability) {
      for (const e of ability.effects()) {
        const targets = e.target === 'both' ? ['player', 'opponent'] : [e.target];
        for (const target of targets) add(target, e.id, count, e.name, e);
      }
    } else if (ability.mechanic === 'stun') {
      add('opponent', ability.name, count * ability.duration, ability.name);
    } else {
      add(impactTarget(ability.mechanic, ability.caster), ability.mechanic, count, ability.name);
    }
  }
  return [...groups].map(([key, { target, count, name, effect }]) => {
    const prefix = (target === 'player' ? 'Игрок' : 'Враг') + ' · ';
    if (!effect) return { key, text: prefix + name + ' ×' + count };
    const instant = effect.frequency === 'once' && !effect.restore;
    const stacks = effect.stacks * count;
    if (typeof effect.value !== 'number') {
      return { key, text: prefix + attributes[effect.attribute].label + ' ' + valueText(effect.value) + ' ×' + count };
    }
    const value = magnitude({ value: effect.value, restacking: effect.restacking, stacks: instant ? effect.stacks : stacks })
      * (instant ? count : 1);
    const amount = effect.attribute === 'shld' && value > 0 ? value : signed(value);
    const time = instant ? '' : ' (' + (effect.infinite ? '∞' : duration(stacks, effect.unit === 'attack')) + ')';
    return { key, text: prefix + amount + ' ' + attributes[effect.attribute].label + time };
  });
}
