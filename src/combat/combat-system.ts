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
import type { SpinAction } from './spin-rules.ts';
import { slotWeights, symbolsByMode } from './symbols.ts';
import type { SlotMode, SlotSymbol, SpinSymbols } from './symbols.ts';
import { configureTurn, getTurnInfo, initialTurn } from './turn.ts';
import type { Modifier, TurnRules, TurnState } from './turn.ts';

export type CombatStatus = 'ongoing' | 'victory' | 'defeat' | 'escape';

export interface CombatState {
  readonly player: PlayerEntity;
  readonly opponent: OpponentEntity;
  readonly stunSpinsRemaining: number;
  readonly status: CombatStatus;
}

export interface SpinEffect extends SpinAction {
  readonly hpChange: number;
  readonly targetId: string | null;
  readonly xpGain: number;
  readonly bldGain: number;
  /** Snapshot after this group, before the end-of-turn check. */
  readonly state: CombatState;
}

export interface SpinResult {
  readonly symbols: SpinSymbols;
  readonly effects: readonly SpinEffect[];
  readonly status: CombatStatus;
}

export interface EscapePenalty {
  readonly hpLoss: number;
  readonly bldLoss: number;
}

interface HpEffect {
  readonly role: CombatRole;
  readonly change: number;
}

export type SpecialAction = (state: CombatState, multiplier: number) => HpEffect | void;

export interface CombatOpponentInit extends OpponentEntityInit {
  readonly secondaryAbility?: SpecialAction;
}

export interface CombatLocation {
  readonly environmentalWeight?: number;
  readonly onEnvironmental?: SpecialAction;
}

interface ActionEffect {
  readonly hp?: HpEffect;
  readonly stunSpins?: number;
  readonly xpGain?: number;
  readonly bldGain?: number;
}

const SPIN_HISTORY_LIMIT = 3;

function getStatus(player: CombatEntity, opponent: CombatEntity): CombatStatus {
  if (player.currentHp === 0) return 'defeat';
  if (opponent.currentHp === 0) return 'victory';
  return 'ongoing';
}

function attackDamage(atk: number, multiplier: number, def: number): number {
  return Math.max(1, atk * multiplier - def);
}

export class CombatSystem {
  private readonly initialState: CombatState;
  private readonly environmentalWeight: number;
  private readonly enemyAbility?: SpecialAction;
  private readonly environmentalEvent?: SpecialAction;
  private readonly rules: TurnRules;
  private currentState: CombatState;
  private recentSpins: readonly SpinResult[] = Object.freeze([]);
  private turnState: TurnState = initialTurn;
  private pending: SpinSymbols | null = null;

  constructor(
    player: PlayerEntityInit,
    opponent: CombatOpponentInit,
    location: CombatLocation = {},
    rules: Partial<TurnRules> = {},
  ) {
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
    this.rules = configureTurn(rules);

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
    return this.distributionFor(this.state);
  }

  distributionFor(state: CombatState) {
    const mode = state.stunSpinsRemaining > 0 ? 'stun' : 'normal';
    return getSlotDistribution(mode, state.player.lck, state.opponent.lck, this.environmentalWeight);
  }

  get turn() {
    return getTurnInfo(this.turnState, this.rules, this.state.player.bld, this.state.status === 'ongoing');
  }

  get escapePenalty(): EscapePenalty {
    const { player, opponent } = this.state;
    const damage = attackDamage(opponent.atk, this.rules.escapeDamageMultiplier, player.def);
    return {
      hpLoss: Math.min(damage, Math.max(0, player.currentHp - 1)),
      bldLoss: Math.min(opponent.atk * this.rules.escapeBloodMultiplier, player.bld),
    };
  }

  activate(modifier: Modifier): boolean {
    const ability = this.turn[modifier];
    if (ability.status !== 'available') return false;
    this.spendBlood(ability.cost);
    this.turnState = { ...this.turnState, [modifier]: true };
    return true;
  }

  startSpin(symbols: SpinSymbols): boolean {
    if (!this.turn.canStart) return false;
    this.queueRoll(symbols);
    return true;
  }

  reroll(symbols: SpinSymbols): boolean {
    const { reroll, rerollCount } = this.turn;
    if (reroll.status !== 'available') return false;
    this.queueRoll(symbols);
    this.spendBlood(reroll.cost);
    this.turnState = { ...this.turnState, rerollCount: rerollCount + 1 };
    return true;
  }

  reelStopped(reel: 2 | 3): void {
    if (this.turnState.phase !== 'spinning') return;
    if (reel === 2) this.turnState = { ...this.turnState, secondStopped: true };
    else this.turnState = { ...this.turnState, phase: 'awaiting' };
  }

  acceptSpin(): SpinResult | null {
    if (!this.pending || this.turnState.phase !== 'awaiting') return null;
    const symbols = this.pending;
    this.pending = null;
    this.turnState = { ...this.turnState, phase: 'applying' };

    // Resolve every group against the previous snapshot, even after a lethal hit.
    const effects: SpinEffect[] = [];
    let state = this.state;
    for (const action of resolveSpin(symbols, this.turnState)) {
      const effect = this.applyAction(state, action);
      effects.push(effect);
      state = effect.state;
    }

    const status = getStatus(state.player, state.opponent);
    const stunSpinsRemaining = state.stunSpinsRemaining - (this.slotMode === 'stun' ? 1 : 0);
    this.currentState = Object.freeze({ ...state, stunSpinsRemaining, status });
    const result = Object.freeze({ symbols, effects: Object.freeze(effects), status });
    this.recentSpins = Object.freeze([...this.recentSpins, result].slice(-SPIN_HISTORY_LIMIT));
    return result;
  }

  escape(): EscapePenalty | null {
    if (!this.turn.canStart) return null;
    const penalty = this.escapePenalty;
    const { player } = this.state;
    this.turnState = { ...initialTurn, phase: 'applying' };
    this.currentState = Object.freeze({
      ...this.state,
      player: createPlayer({ ...player, currentHp: player.currentHp - penalty.hpLoss, bld: player.bld - penalty.bldLoss }),
      stunSpinsRemaining: 0,
      status: 'escape',
    });
    return penalty;
  }

  completeTurn(): void {
    if (this.turnState.phase === 'applying') this.turnState = { ...initialTurn, phase: 'completed' };
  }

  prepareTurn(): void {
    if (this.turnState.phase === 'completed' && this.state.status === 'ongoing') this.turnState = initialTurn;
  }

  updatePlayer(patch: PlayerStatEdit): void {
    if (!this.turn.canEditStats) return;
    this.updateParticipants(createPlayer({ ...this.state.player, ...patch }), this.state.opponent);
  }

  updateOpponent(patch: OpponentStatEdit): void {
    if (!this.turn.canEditStats) return;
    this.updateParticipants(this.state.player, createOpponent({ ...this.state.opponent, ...patch }));
  }

  restoreHealth(role: CombatRole): number {
    if (!this.turn.canEditStats) return 0;
    const entity = this.state[role];
    this.currentState = Object.freeze({ ...this.state, [role]: withHp(entity, entity.maxHp) });
    return entity.maxHp - entity.currentHp;
  }

  restart({ keepStats = false }: { keepStats?: boolean } = {}): void {
    const { player, opponent } = this.state;
    this.currentState = keepStats ? Object.freeze({
      player: withHp(player, player.maxHp),
      opponent: withHp(opponent, opponent.maxHp),
      stunSpinsRemaining: 0,
      status: 'ongoing',
    }) : this.initialState;
    this.pending = null;
    this.turnState = initialTurn;
    this.recentSpins = Object.freeze([]);
  }

  private queueRoll(symbols: SpinSymbols): void {
    const allowed: readonly SlotSymbol[] = symbolsByMode[this.slotMode];
    if (symbols.length !== 3 || symbols.some((symbol) => !allowed.includes(symbol))) {
      throw new RangeError(`Spin must use three symbols from the ${this.slotMode} slot set`);
    }
    this.pending = Object.freeze([...symbols] as const);
    this.turnState = { ...this.turnState, phase: 'spinning', secondStopped: false };
  }

  private spendBlood(cost: number): void {
    const player = Object.freeze({ ...this.state.player, bld: this.state.player.bld - cost });
    this.currentState = Object.freeze({ ...this.state, player });
  }

  private updateParticipants(player: PlayerEntity, opponent: OpponentEntity): void {
    const status = this.state.status === 'ongoing' ? getStatus(player, opponent) : this.state.status;
    this.currentState = Object.freeze({ ...this.state, player, opponent, status });
    if (status !== 'ongoing') this.turnState = { ...initialTurn, phase: 'completed' };
  }

  private applyAction(state: CombatState, action: SpinAction): SpinEffect {
    const { hp, stunSpins = 0, xpGain = 0, bldGain = 0 } = this.resolveAction(state, action);
    const next = { ...state, stunSpinsRemaining: state.stunSpinsRemaining + stunSpins };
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
    if (xpGain || bldGain) {
      next.player = createPlayer({
        ...next.player,
        xp: Math.min(Number.MAX_SAFE_INTEGER, next.player.xp + xpGain),
        bld: Math.min(Number.MAX_SAFE_INTEGER, next.player.bld + bldGain),
      });
    }
    return Object.freeze({
      ...action, hpChange, targetId,
      xpGain: next.player.xp - state.player.xp,
      bldGain: next.player.bld - state.player.bld,
      state: Object.freeze(next),
    });
  }

  private resolveAction(state: CombatState, { action, multiplier }: SpinAction): ActionEffect {
    const { player, opponent } = state;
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
      case 'BLD':
        return { bldGain: this.rules.bloodPerSymbol * multiplier };
      case 'ENEMY_ABILITY':
      case 'ENV': {
        const handler = action === 'ENV' ? this.environmentalEvent : this.enemyAbility;
        const hp = handler?.(state, multiplier);
        return hp ? { hp } : {};
      }
    }
  }
}
