import { DeferredEffects } from './combat/deferred.ts';
import { createPlayer, spendStatPoint, type PlayerEntity, type PrimaryStat } from './combat/entity.ts';
import type { CombatSystem } from './combat/combat-system.ts';
import { resolveAbility } from './content/ability.ts';
import type { Library } from './content/library.ts';

export const levelAbilities = { def: 'LVLUP_SHLD', lck: 'LVLUP_LCK' } as const;

// Only earned increases travel between encounters. Equipment, editor overrides
// and combat modifiers belong to the current loadout or battle.
export class PlayerProgress {
  readonly deferred = new DeferredEffects();
  private gains = { str: 0, def: 0, lck: 0 };
  private xp = 0;
  private spent = 0;

  private readonly library: Library;

  constructor(library: Library) { this.library = library; }

  prepare<T extends PlayerEntity>(template: T) {
    const player = createPlayer({
      ...template, xp: this.xp, spentStatPoints: this.spent,
      str: template.str + this.gains.str, def: template.def + this.gains.def, lck: template.lck + this.gains.lck,
      currentHp: undefined,
    });
    return { ...template, ...player };
  }

  beginEncounter(battle: CombatSystem) {
    const events = this.deferred.activate(battle);
    const restoreBattle = battle.captureStart();
    const gains = { ...this.gains };
    const spent = this.spent;
    this.setExperience(battle.state.player.xp);
    const xp = this.xp;
    return {
      events,
      rewind: () => {
        restoreBattle();
        // Discard rewards queued by the abandoned attempt. Opening casts are
        // already represented in the restored battle and must not run again.
        this.deferred.clear();
        this.gains = { ...gains };
        this.spent = spent;
        this.setExperience(xp);
      },
    };
  }

  reset() {
    this.xp = this.spent = 0;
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
