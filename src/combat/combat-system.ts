import { createCombatEntity, withHp } from './entity.ts';
import type { CombatEntity, CombatEntityInit, CombatRole } from './entity.ts';
import { resolveSpin } from './spin-rules.ts';
import type { SlotSymbol, SpinSymbols } from './symbols.ts';

export type CombatStatus = 'ongoing' | 'victory' | 'defeat';

export interface CombatState {
  readonly player: CombatEntity;
  readonly opponent: CombatEntity;
  readonly status: CombatStatus;
}

export interface SpinResult {
  readonly symbols: SpinSymbols;
  readonly action: SlotSymbol;
  readonly multiplier: number;
  readonly hpChange: number;
  readonly targetId: string | null;
  readonly status: CombatStatus;
}

const SPIN_HISTORY_LIMIT = 3;

function getStatus(player: CombatEntity, opponent: CombatEntity): CombatStatus {
  if (player.currentHp === 0) return 'defeat';
  if (opponent.currentHp === 0) return 'victory';
  return 'ongoing';
}

export class CombatSystem {
  private currentState: CombatState;
  private recentSpins: readonly SpinResult[] = Object.freeze([]);

  constructor(player: CombatEntityInit, opponent: CombatEntityInit) {
    if (player.id === opponent.id) {
      throw new Error('Combat participants must have unique IDs');
    }

    const playerEntity = createCombatEntity(player);
    const opponentEntity = createCombatEntity(opponent);
    this.currentState = Object.freeze({
      player: playerEntity,
      opponent: opponentEntity,
      status: getStatus(playerEntity, opponentEntity),
    });
  }

  get state(): CombatState {
    return this.currentState;
  }

  get history(): readonly SpinResult[] {
    return this.recentSpins;
  }

  applySpin(symbols: SpinSymbols): SpinResult | null {
    if (this.currentState.status !== 'ongoing') return null;

    const effect = resolveSpin(symbols);
    const next = { ...this.currentState };
    let hpChange = 0;
    let targetId: string | null = null;

    if (effect.target !== null) {
      const target = next[effect.target];
      const updated = withHp(target, target.currentHp + effect.hpChange);
      next[effect.target] = updated;
      hpChange = updated.currentHp - target.currentHp;
      targetId = target.id;
    }

    next.status = getStatus(next.player, next.opponent);
    const result: SpinResult = Object.freeze({
      symbols: Object.freeze([...symbols] as const),
      action: effect.action,
      multiplier: effect.multiplier,
      hpChange,
      targetId,
      status: next.status,
    });

    this.currentState = Object.freeze(next);
    this.recentSpins = Object.freeze([...this.recentSpins, result].slice(-SPIN_HISTORY_LIMIT));
    return result;
  }

  restoreHealth(role: CombatRole): void {
    const entity = this.currentState[role];
    this.currentState = Object.freeze({
      ...this.currentState,
      [role]: withHp(entity, entity.maxHp),
    });
  }

  restart(): void {
    const { player, opponent } = this.currentState;
    this.currentState = Object.freeze({
      player: withHp(player, player.maxHp),
      opponent: withHp(opponent, opponent.maxHp),
      status: 'ongoing',
    });
    this.recentSpins = Object.freeze([]);
  }
}
