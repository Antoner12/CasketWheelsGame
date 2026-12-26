import type { CombatRole } from './entity.ts';
import type { LibraryAbility } from '../content/ability.ts';
import type { CombatSystem } from './combat-system.ts';

import { impactTarget } from './impacts.ts';

function specialKey(ability: Exclude<LibraryAbility, { effects: unknown }>) {
  return ability.mechanic === 'stun' ? 'opponent:' + ability.name
    : impactTarget(ability.mechanic, ability.caster) + ':' + ability.mechanic;
}

// The first part of the queue belongs to the encounter, not to the hero's
// persistent progression. Recompute amounts from the loadout until battle start.
export class DeferredShields {
  private disabled = new Set<CombatRole>();

  entries(playerDef: number, enemyDef: number) {
    return (['player', 'opponent'] as const).flatMap(target => {
      const amount = Math.floor((target === 'player' ? playerDef : enemyDef) / 5);
      if (amount < 1 || this.disabled.has(target)) return [];
      return [{ target, amount, name: 'Врожденный щит' }];
    });
  }

  remove(target: CombatRole) { this.disabled.add(target); }
  restore(target: CombatRole) { this.disabled.delete(target); }
  get hasRemoved() { return this.disabled.size > 0; }
  reset() { this.disabled.clear(); }

  take(playerDef: number, enemyDef: number) {
    const entries = this.entries(playerDef, enemyDef);
    this.reset();
    return entries;
  }
}

interface Entry {
  readonly levelReward: boolean;
  readonly ability: LibraryAbility;
  readonly count: number;
}

// Preserve application order across sources. Only the preview may group non-adjacent casts.
export class DeferredEffects {
  private pending: Entry[] = [];

  get entries(): readonly Entry[] { return this.pending; }

  add(ability: LibraryAbility, count = 1, levelReward = false) {
    if (!Number.isSafeInteger(count) || count < 1) throw new RangeError('Invalid application count');
    this.pending.push({ ability, count, levelReward });
  }

  clear() { this.pending = []; }

  clearLevelRewards() {
    this.pending = this.pending.filter(entry => !entry.levelReward);
  }

  // Remove only the selected recipient and component of a compound ability.
  remove(key: string) {
    this.pending = this.pending.flatMap(entry => {
      const { ability } = entry;
      if (!('effects' in ability)) return specialKey(ability) === key ? [] : [entry];
      const remaining = ability.effects().flatMap(effect => {
        const targets = effect.target === 'both' ? ['player', 'opponent'] as const : [effect.target];
        return targets.filter(target => target + ':' + effect.id !== key).map(target => ({ ...effect, target }));
      });
      return remaining.length ? [{ ...entry, ability: { ...ability, effects: () => remaining } }] : [];
    });
  }

  activate(battle: CombatSystem) {
    if (!this.pending.length) return [];
    const events = battle.castAbilities(this.pending);
    if (events) this.pending = [];
    return events ?? [];
  }
}
