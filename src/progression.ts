import type { Inventory } from './combat/inventory.ts';
import { DeferredEffects } from './combat/deferred.ts';
import { createPlayer, spendStatPoint, type PlayerEntity, type PrimaryStat } from './combat/entity.ts';
import type { CombatSystem } from './combat/combat-system.ts';
import { resolveAbility } from './content/ability.ts';
import type { Library } from './content/library.ts';

export const levelAbilities = { def: 'LVLUP_SHLD', lck: 'LVLUP_LCK' } as const;

// Carry earned increases and item IDs between encounters. Editor overrides
// and temporary combat modifiers stay in their battle.
export class PlayerProgress {
  readonly deferred = new DeferredEffects();
  private inventory?: Inventory;
  private gains = { str: 0, def: 0, lck: 0 };
  private xp = 0;
  private blood?: number;
  private spent = 0;

  private readonly library: Library;

  constructor(library: Library) { this.library = library; }

  prepare<T extends PlayerEntity>(template: T) {
    const player = createPlayer({
      ...template, inventory: this.inventory ?? template.inventory, xp: this.xp, bld: this.blood ?? template.bld, spentStatPoints: this.spent,
      str: template.str + this.gains.str, def: template.def + this.gains.def, lck: template.lck + this.gains.lck,
      currentHp: undefined,
    });
    return { ...template, ...player };
  }

  rememberVictory(player: PlayerEntity) {
    this.rememberInventory(player);
    this.blood = player.bld;
    this.setExperience(player.xp);
  }

  rememberInventory(player: PlayerEntity) {
    this.inventory = player.inventory;
  }

  beginEncounter(battle: CombatSystem) {
    this.rememberInventory(battle.state.player);
    const { events, rewind: restoreBattle } = battle.captureStart();
    const gains = { ...this.gains };
    const spent = this.spent;
    this.setExperience(battle.state.player.xp);
    const xp = this.xp;
    const blood = this.blood;
    return {
      events,
      rewind: () => {
        restoreBattle();
        this.rememberInventory(battle.state.player);
        // Discard rewards queued by the abandoned attempt.
        this.deferred.clear();
        this.gains = { ...gains };
        this.spent = spent;
        this.blood = blood;
        this.setExperience(xp);
      },
    };
  }

  reset() {
    this.xp = this.spent = 0;
    this.blood = undefined;
    this.gains = { str: 0, def: 0, lck: 0 };
    this.deferred.clearLevelRewards();
  }

  setExperience(xp: number) {
    this.xp = xp;
  }

  allocate(stat: PrimaryStat, source: PlayerEntity | CombatSystem): PlayerEntity | null {
    let player: PlayerEntity;
    if ('state' in source) {
      if (!source.allocate(stat)) return null;
      player = source.state.player;
    } else {
      const upgraded = spendStatPoint(source, stat);
      if (!upgraded) return null;
      player = upgraded;
    }
    this.gains[stat]++;
    this.xp = player.xp;
    this.spent = player.spentStatPoints;
    if (stat !== 'str') {
      const ability = resolveAbility(this.library, levelAbilities[stat], 'player')!;
      if ('state' in source && source.state.status === 'ongoing') source.castAbility(ability);
      else this.deferred.add(ability, 1, true);
    }
    return 'state' in source ? source.state.player : player;
  }
}
