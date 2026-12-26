import type { LibraryAbility } from '../content/ability.ts';
import type { CombatSystem } from './combat-system.ts';

interface Entry {
  readonly ability: LibraryAbility;
  readonly count: number;
}

// Preserve application order across sources. Only the preview may group non-adjacent casts.
export class DeferredEffects {
  private pending: Entry[] = [];

  get entries(): readonly Entry[] { return this.pending; }

  add(ability: LibraryAbility, count = 1) {
    if (!Number.isSafeInteger(count) || count < 1) throw new RangeError('Invalid application count');
    this.pending.push({ ability, count });
  }

  activate(battle: CombatSystem) {
    if (!this.pending.length) return;
    if (battle.castAbilities(this.pending)) this.pending = [];
  }
}
