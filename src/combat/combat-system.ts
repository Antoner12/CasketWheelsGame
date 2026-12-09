import { createOpponent, createPlayer, withHp } from './entity.ts';
import type {
  CombatEntity,
  CombatRole,
  OpponentEntity,
  OpponentEntityInit,
  OpponentStatEdit,
  PlayerEntity,
  PlayerEntityInit,
  PlayerStatEdit,
} from './entity.ts';
import { getSlotDistribution } from './slots.ts';
import { resolveSpin } from './spin-rules.ts';
import { slotWeights, symbolsByMode } from './symbols.ts';
import type { SlotMode, SlotSymbol, SpinMultiplier, SpinSymbols } from './symbols.ts';

export type CombatStatus = 'ongoing' | 'victory' | 'defeat';

export interface CombatState {
  readonly player: PlayerEntity;
  readonly opponent: OpponentEntity;
  readonly stunSpinsRemaining: number;
  readonly status: CombatStatus;
}

export interface SpinResult {
  readonly symbols: SpinSymbols;
  readonly action: SlotSymbol;
  readonly multiplier: SpinMultiplier;
  readonly hpChange: number;
  readonly targetId: string | null;
  readonly xpGain: number;
  readonly rubGain: number;
  readonly status: CombatStatus;
}

interface HpEffect {
  readonly role: CombatRole;
  readonly change: number;
}

export type SpecialAction = (state: CombatState, multiplier: SpinMultiplier) => HpEffect | void;

export interface CombatOpponentInit extends OpponentEntityInit {
  readonly secondaryAbility?: SpecialAction;
}

export interface CombatLocation {
  readonly environmentalWeight?: number;
  readonly onEnvironmental?: SpecialAction;
}

interface ActionEffect {
  readonly hp?: HpEffect;
  readonly stunSpins?: SpinMultiplier;
  readonly xpGain?: number;
  readonly rubGain?: number;
}

const SPIN_HISTORY_LIMIT = 3;

function getStatus(player: CombatEntity, opponent: CombatEntity): CombatStatus {
  if (player.currentHp === 0) return 'defeat';
  if (opponent.currentHp === 0) return 'victory';
  return 'ongoing';
}

function attackDamage(atk: number, multiplier: SpinMultiplier, def: number): number {
  return Math.max(1, atk * multiplier - def);
}

export class CombatSystem {
  private readonly initialState: CombatState;
  private readonly environmentalWeight: number;
  private readonly enemyAbility?: SpecialAction;
  private readonly environmentalEvent?: SpecialAction;
  private currentState: CombatState;
  private recentSpins: readonly SpinResult[] = Object.freeze([]);

  constructor(player: PlayerEntityInit, opponent: CombatOpponentInit, location: CombatLocation = {}) {
    if (player.id === opponent.id) {
      throw new Error('Combat participants must have unique IDs');
    }

    const playerEntity = createPlayer(player);
    const opponentEntity = createOpponent(opponent);
    this.initialState = Object.freeze({
      player: playerEntity,
      opponent: opponentEntity,
      stunSpinsRemaining: 0,
      status: getStatus(playerEntity, opponentEntity),
    });
    this.currentState = this.initialState;

    this.environmentalWeight = location.environmentalWeight ?? slotWeights.normal.ENV;
    if (!Number.isSafeInteger(this.environmentalWeight) || this.environmentalWeight < 0) {
      throw new RangeError('Environmental weight must be a nonnegative integer');
    }
    this.enemyAbility = opponent.secondaryAbility;
    this.environmentalEvent = location.onEnvironmental;
  }

  get state(): CombatState {
    return this.currentState;
  }

  get history(): readonly SpinResult[] {
    return this.recentSpins;
  }

  get slotMode(): SlotMode {
    return this.state.stunSpinsRemaining > 0 ? 'stun' : 'normal';
  }

  get slotDistribution() {
    return getSlotDistribution(this.slotMode, this.state.player.lck, this.state.opponent.lck, this.environmentalWeight);
  }

  applySpin(symbols: SpinSymbols): SpinResult | null {
    if (this.state.status !== 'ongoing') return null;
    const mode = this.slotMode;
    const allowed: readonly SlotSymbol[] = symbolsByMode[mode];
    if (symbols.length !== 3 || symbols.some((symbol) => !allowed.includes(symbol))) {
      throw new RangeError(`Spin must use three symbols from the ${mode} slot set`);
    }

    const { action, multiplier } = resolveSpin(symbols);
    const { hp, stunSpins = 0, xpGain = 0, rubGain = 0 } = this.resolveAction(action, multiplier);
    const next = { ...this.state };
    let hpChange = 0;
    let targetId: string | null = null;

    if (hp) {
      const target = next[hp.role];
      const nextHp = target.currentHp + hp.change;
      if (hp.role === 'player') next.player = withHp(next.player, nextHp);
      else next.opponent = withHp(next.opponent, nextHp);
      hpChange = next[hp.role].currentHp - target.currentHp;
      targetId = target.id;
    }
    if (xpGain || rubGain) {
      next.player = createPlayer({ ...next.player, xp: next.player.xp + xpGain, rub: next.player.rub + rubGain });
    }

    next.stunSpinsRemaining = mode === 'stun' ? next.stunSpinsRemaining - 1 : stunSpins;
    next.status = getStatus(next.player, next.opponent);
    const result: SpinResult = Object.freeze({
      symbols: Object.freeze([...symbols] as const),
      action, multiplier, hpChange, targetId, xpGain, rubGain, status: next.status,
    });

    this.currentState = Object.freeze(next);
    this.recentSpins = Object.freeze([...this.recentSpins, result].slice(-SPIN_HISTORY_LIMIT));
    return result;
  }

  updatePlayer(patch: PlayerStatEdit): void {
    this.updateParticipants(createPlayer({ ...this.state.player, ...patch }), this.state.opponent);
  }

  updateOpponent(patch: OpponentStatEdit): void {
    this.updateParticipants(this.state.player, createOpponent({ ...this.state.opponent, ...patch }));
  }

  restoreHealth(role: CombatRole): void {
    const entity = this.state[role];
    this.currentState = Object.freeze({ ...this.state, [role]: withHp(entity, entity.maxHp) });
  }

  restart({ keepStats = false }: { keepStats?: boolean } = {}): void {
    const { player, opponent } = this.state;
    this.currentState = keepStats ? Object.freeze({
      player: withHp(player, player.maxHp),
      opponent: withHp(opponent, opponent.maxHp),
      stunSpinsRemaining: 0,
      status: 'ongoing',
    }) : this.initialState;
    this.recentSpins = Object.freeze([]);
  }

  private updateParticipants(player: PlayerEntity, opponent: OpponentEntity): void {
    const status = this.state.status === 'ongoing' ? getStatus(player, opponent) : this.state.status;
    this.currentState = Object.freeze({ ...this.state, player, opponent, status });
  }

  private resolveAction(action: SlotSymbol, multiplier: SpinMultiplier): ActionEffect {
    const { player, opponent } = this.state;
    switch (action) {
      case 'ATK':
      case 'POWER_ATK': {
        const atk = player.atk + (action === 'POWER_ATK' ? 1 : 0);
        return { hp: { role: 'opponent', change: -attackDamage(atk, multiplier, opponent.def) } };
      }
      case 'DMG':
        return { hp: { role: 'player', change: -attackDamage(opponent.atk, multiplier, player.def) } };
      case 'STUN':
        return { stunSpins: multiplier };
      case 'XP':
        return { xpGain: multiplier };
      case 'RUB':
        return { rubGain: 10 * multiplier };
      case 'ENEMY_ABILITY': {
        const hp = this.enemyAbility?.(this.state, multiplier);
        return hp ? { hp } : {};
      }
      case 'ENV': {
        const hp = this.environmentalEvent?.(this.state, multiplier);
        return hp ? { hp } : {};
      }
    }
  }
}
