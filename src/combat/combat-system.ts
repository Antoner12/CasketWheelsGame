import { credit, RewardSession } from '../rewards/session.ts';
import { assignItem, emptyCatalog, trinketSlots, validateSlot, type InventoryCatalog, type InventorySlot, type TrinketSlot } from './inventory.ts';
import { grantShield } from './shield.ts';
import type { LibraryAbility } from '../content/ability.ts';
import { DeferredEffects, type DeferredShields } from './deferred.ts';
import { createOpponent, createPlayer, withHp, withResources } from './entity.ts';
import type {
  CombatEntity,
  CombatRole,
  OpponentEntityInit,
  OpponentStatEdit,
  PlayerEntityInit,
  PlayerStatEdit,
  PrimaryStat,
} from './entity.ts';
import { canReceiveImpact, clearRoleImpacts, setDebugUnkillable, grantImpact, impactKinds, impactTarget, opposite, spendImpact, type Cleanse, type Impact } from './impacts.ts';
import { equipInventory, takeDamage, editStats, initialStats, upgradePlayer } from './battle-stats.ts';
import { advanceEffects, applyEffects, cleanseEffects, clearEffects, refreshDynamic, removeEffect } from './over-time.ts';
import type { EffectDefinition, EffectEvent, EffectFrame, EffectState } from './over-time.ts';
import { getSlotDistribution } from './slots.ts';
import { resolveSpin } from './spin-rules.ts';
import type { SpinAction } from './spin-rules.ts';
import { slotWeights } from './symbols.ts';
import type { SlotMode, SlotSymbol, SpinSymbols } from './symbols.ts';
import { beginRoll, stopReel, purchaseModifier, configureTurn, getTurnInfo, initialTurn } from './turn.ts';
import type { Modifier, TurnRules, TurnState } from './turn.ts';

export type CombatStatus = 'ongoing' | 'victory' | 'defeat' | 'escape';

interface StunPeriod {
  readonly spins: number;
  readonly slotsMultiplier: number;
}

export interface CombatState extends EffectState {
  readonly itemUsedInStun: boolean;
  readonly stunQueue: readonly StunPeriod[];
  readonly stunSpinsRemaining: number;
  readonly status: CombatStatus;
  readonly victoryXp?: number;
  readonly victoryBld?: number;
}

interface ImpactGrant {
  readonly kind: Impact;
  readonly target: CombatRole;
  readonly stacks: number;
}

export interface SpinEffect extends SpinAction {
  readonly cancelled: boolean;
  readonly saved: boolean;
  readonly refreshEvents: readonly EffectEvent[];
  readonly echoed: boolean;
  readonly ignoredDef: boolean;
  readonly pierced: boolean;
  readonly cleanse?: { readonly kind: Cleanse; readonly target: CombatRole; readonly events: readonly EffectEvent[] };
  readonly reflections: number;
  readonly impact?: ImpactGrant;
  readonly afterAttack: readonly EffectFrame<CombatState>[];
  readonly stunSpins: number;
  readonly shieldChange: number;
  readonly hpChange: number;
  readonly targetId: string | null;
  readonly xpGain: number;
  readonly bldGain: number;
  /** Snapshot after this group, before the end-of-turn check. */
  readonly state: CombatState;
}

export interface SpecialFrame extends EffectFrame<CombatState> {
  readonly group: number;
  readonly name: string;
  readonly icon: string;
  readonly message: string;
}

export interface SpinResult {
  readonly symbols: SpinSymbols;
  readonly effects: readonly SpinEffect[];
  readonly applications: readonly SpecialFrame[];
  readonly overTime: readonly EffectFrame<CombatState>[];
  readonly status: CombatStatus;
}

interface AbilityFrame extends EffectFrame<CombatState> {
  readonly impact?: ImpactGrant;
}

export interface ItemResult extends AbilityFrame {
  readonly itemId: string;
  readonly name: string;
  readonly cancelled: boolean;
  readonly overTime: readonly EffectFrame<CombatState>[];
  readonly status: CombatStatus;
}

export type TurnResult = SpinResult | ItemResult;

export interface EscapePenalty {
  readonly hpLoss: number;
  readonly bldLoss: number;
  readonly reflectedHit?: { readonly hpChange: number; readonly shieldChange: number };
}

interface HpEffect {
  readonly role: CombatRole;
  readonly damage: number;
}

export interface SpecialAction {
  readonly name: string;
  readonly icon: string;
  readonly message?: string;
  readonly effects: (state: CombatState, multiplier: number) => readonly EffectDefinition[];
}

export interface StunAction {
  readonly mechanic: 'stun';
  readonly name: string;
  readonly icon: string;
  readonly scaleWithCombo: boolean;
  readonly duration: number;
  readonly stunSlotsMultiplier: number;
}

export interface ImpactAction {
  readonly mechanic: Impact | Cleanse;
  readonly caster: CombatRole;
  readonly name: string;
  readonly icon: string;
  readonly scaleWithCombo: boolean;
}

export type CombatAbility = StunAction | SpecialAction | ImpactAction;

export interface Passive {
  readonly ability: LibraryAbility;
  readonly count: number;
}

export interface CombatPlayerInit extends PlayerEntityInit {
  readonly catalog?: InventoryCatalog;
  readonly passive?: Passive;
  readonly startingImpacts?: Partial<Record<Impact, number>>;
  readonly characterAbility?: CombatAbility;
  readonly casketAbility?: CombatAbility;
}

export interface CombatOpponentInit extends OpponentEntityInit {
  readonly xpBounty?: number;
  readonly bldBounty?: number;
  readonly passive?: Passive;
  readonly startingImpacts?: Partial<Record<Impact, number>>;
  readonly secondaryAbility?: SpecialAction | ImpactAction;
}

export interface CombatLocation {
  readonly environmentalWeight?: number;
  readonly onEnvironmental?: SpecialAction;
}

interface ActionEffect {
  readonly special?: StunAction | ImpactAction;
  readonly hp?: HpEffect;
  readonly recovery?: number;
  readonly xpGain?: number;
  readonly bldGain?: number;
}

const TURN_HISTORY_LIMIT = 3;
const noStun = { itemUsedInStun: false, stunQueue: Object.freeze([]), stunSpinsRemaining: 0 };

function stunPeriod(ability: StunAction, combo: number): StunPeriod {
  return Object.freeze({
    spins: ability.duration * (ability.scaleWithCombo ? combo : 1),
    slotsMultiplier: ability.stunSlotsMultiplier,
  });
}

// Keep each application at its own strength, including mixed casts from the debugger.
function enqueueStun(state: CombatState, period: StunPeriod): CombatState {
  return Object.freeze({
    ...state, stunQueue: Object.freeze([...state.stunQueue, period]),
    stunSpinsRemaining: state.stunSpinsRemaining + period.spins,
  });
}

function consumeStunTurn(state: CombatState): CombatState {
  if (state.stunSpinsRemaining <= 1) return Object.freeze({ ...state, ...noStun });
  const [current, ...rest] = state.stunQueue;
  if (current.spins > 1) rest.unshift(Object.freeze({ ...current, spins: current.spins - 1 }));
  return Object.freeze({
    ...state, stunQueue: Object.freeze(rest), stunSpinsRemaining: state.stunSpinsRemaining - 1,
  });
}

function actor(symbol: SlotSymbol): CombatRole | undefined {
  if (symbol === 'ENV') return;
  return symbol === 'DMG' || symbol === 'ENEMY_ABILITY' ? 'opponent' : 'player';
}

function executeSpecial(state: CombatState, ability: StunAction | ImpactAction, multiplier: number): {
  state: CombatState;
  impact?: ImpactGrant;
  cleanse?: SpinEffect['cleanse'];
  stunSpins?: number;
} {
  if (ability.mechanic === 'stun') {
    const stun = stunPeriod(ability, multiplier);
    return { state: enqueueStun(state, stun), stunSpins: stun.spins };
  }
  const kind = ability.mechanic;
  const target = impactTarget(kind, ability.caster);
  if (kind === 'Cleanse' || kind === 'SelfCleanse') {
    const frame = cleanseEffects(state, target);
    const impacts = clearRoleImpacts(frame.state.impacts, target);
    return {
      state: Object.freeze({ ...frame.state, impacts, ...(target === 'opponent' && noStun) }),
      cleanse: { kind, target, events: frame.events },
    };
  }
  const impact = { kind, target, stacks: ability.scaleWithCombo ? multiplier : 1 };
  return { state: addImpact(state, impact), impact };
}

function addImpact(state: CombatState, { target, kind, stacks }: ImpactGrant): CombatState {
  return Object.freeze({ ...state, impacts: grantImpact(state.impacts, target, kind, stacks) });
}

function getStatus(player: CombatEntity, opponent: CombatEntity): CombatStatus {
  if (player.currentHp === 0) return 'defeat';
  if (opponent.currentHp === 0) return 'victory';
  return 'ongoing';
}

function castOnce(state: CombatState, ability: CombatAbility, multiplier: number): AbilityFrame {
  if ('effects' in ability) return applyEffects(state, ability.effects(state, multiplier), multiplier);
  const result = executeSpecial(state, ability, multiplier);
  return { state: result.state, events: result.cleanse?.events ?? [], impact: result.impact };
}

function checkCancel(state: CombatState, owner?: CombatRole) {
  const impacts = owner ? spendImpact(state.impacts, owner, 'Cancel') : state.impacts;
  return { impacts, cancelled: impacts !== state.impacts };
}

export class CombatSystem {
  readonly catalog: InventoryCatalog;
  private readonly passives: readonly Passive[];
  private opening: { events: readonly EffectEvent[]; rewind: () => void };
  private readonly initialState: CombatState;
  private reward?: RewardSession;
  private settled = false;
  private readonly xpBounty: number;
  private readonly bldBounty: number;
  private readonly environmentalWeight: number;
  private readonly characterAbility?: CombatPlayerInit['characterAbility'];
  private readonly casketAbility?: CombatPlayerInit['casketAbility'];
  private readonly enemyAbility?: CombatOpponentInit['secondaryAbility'];
  private readonly environmentalEvent?: SpecialAction;
  private readonly rules: TurnRules;
  private currentState: CombatState;
  private recentTurns: readonly TurnResult[] = Object.freeze([]);
  private turnState: TurnState = initialTurn;
  private pending: SpinSymbols | null = null;

  constructor(
    player: CombatPlayerInit,
    opponent: CombatOpponentInit,
    location: CombatLocation = {},
    rules: Partial<TurnRules> = {},
    shields?: DeferredShields,
    deferred?: DeferredEffects,
  ) {
    if (player.id === opponent.id) {
      throw new Error('Combat participants must have unique IDs');
    }

    this.xpBounty = opponent.xpBounty ?? 0;
    if (!Number.isSafeInteger(this.xpBounty) || this.xpBounty < 0) throw new RangeError('Invalid XP bounty');
    this.bldBounty = opponent.bldBounty ?? 0;
    if (!Number.isSafeInteger(this.bldBounty) || this.bldBounty < 0) throw new RangeError('Invalid BLD bounty');
    this.characterAbility = player.characterAbility;
    this.enemyAbility = opponent.secondaryAbility;
    this.passives = [player.passive, opponent.passive].filter(p => p !== undefined);
    const playerEntity = createPlayer(player);
    const opponentEntity = createOpponent(opponent);
    this.catalog = player.catalog ?? emptyCatalog;
    for (const slot of trinketSlots) validateSlot(this.catalog, slot, playerEntity.inventory[slot]);
    const stats = initialStats(playerEntity, opponentEntity, undefined, this.catalog);
    let impacts = stats.impacts;
    if (getStatus(playerEntity, opponentEntity) === 'ongoing') {
      for (const role of ['player', 'opponent'] as const) {
        const bonuses = (role === 'player' ? player : opponent).startingImpacts;
        for (const kind of impactKinds) {
          const amount = bonuses?.[kind] ?? 0;
          if (amount !== 0 && this.acceptsImpact(role, kind)) impacts = grantImpact(impacts, role, kind, amount);
        }
      }
    }
    this.initialState = Object.freeze({
      ...stats, impacts,
      activeEffects: Object.freeze([]),
      ...noStun,
      status: getStatus(playerEntity, opponentEntity),
    });
    // Setup exclusions belong to this encounter only. Restart uses the default grants.
    this.currentState = shields?.hasRemoved ? Object.freeze({
      ...this.initialState, ...initialStats(playerEntity, opponentEntity, shields, this.catalog), impacts,
    }) : this.initialState;
    this.rules = configureTurn(rules);

    this.environmentalWeight = location.environmentalWeight ?? slotWeights.normal.ENV;
    if (!Number.isSafeInteger(this.environmentalWeight) || this.environmentalWeight < 0) {
      throw new RangeError('Environmental weight must be a nonnegative integer');
    }
    this.casketAbility = player.casketAbility;
    this.environmentalEvent = location.onEnvironmental;
    this.opening = this.openEncounter(deferred);
  }

  get state(): CombatState {
    return this.currentState;
  }

  get history(): readonly TurnResult[] {
    return this.recentTurns;
  }

  get slotMode(): SlotMode {
    return this.state.stunSpinsRemaining > 0 ? 'stun' : 'normal';
  }

  get slotDistribution() {
    return this.distributionFor(this.state);
  }

  distributionFor(state: CombatState) {
    const mode = state.stunSpinsRemaining > 0 ? 'stun' : 'normal';
    return getSlotDistribution(mode, state.player.lck, state.opponent.lck, this.environmentalWeight, !!this.characterAbility, {
      player: !!state.impacts.player.AbiSwap, opponent: !!state.impacts.opponent.AbiSwap,
    });
  }

  get turn() {
    return getTurnInfo(this.turnState, this.rules, this.state.player.bld, this.state.status === 'ongoing',
      this.state.stunSpinsRemaining > 0 && !this.state.itemUsedInStun);
  }

  private previewEscape() {
    const { player, opponent } = this.state;
    const hit = takeDamage(this.state, 'player', opponent.atk * this.rules.escapeDamageMultiplier);
    const damage = player.currentHp - hit.state.player.currentHp;
    const penalty: EscapePenalty = {
      hpLoss: Math.min(damage, Math.max(0, player.currentHp - 1)),
      bldLoss: Math.min(opponent.atk * this.rules.escapeBloodMultiplier, player.bld),
      ...(hit.recipient === 'opponent' && { reflectedHit: {
        hpChange: hit.change, shieldChange: hit.state.opponent.shld - opponent.shld,
      } }),
    };
    return { penalty, state: hit.state };
  }

  get escapePenalty(): EscapePenalty {
    return this.previewEscape().penalty;
  }

  activate(modifier: Modifier): boolean {
    const purchase = purchaseModifier(this.turnState, this.turn, modifier);
    if (!purchase) return false;
    this.spendBlood(purchase.cost);
    this.turnState = purchase.state;
    return true;
  }

  toggleDebugModifier(modifier: Modifier): boolean {
    if (!this.turn.canStart) return false;
    this.turnState = { ...this.turnState, [modifier]: !this.turnState[modifier] };
    return true;
  }

  private acceptsImpact(role: CombatRole, kind: Impact | 'stun' | Cleanse) {
    return canReceiveImpact(kind, !!(role === 'player' ? this.characterAbility : this.enemyAbility));
  }

  private acceptsAbility(ability: CombatAbility) {
    return !('caster' in ability) || this.acceptsImpact(ability.caster, ability.mechanic);
  }

  setDebugUnkillable(role: CombatRole, enabled: boolean): void {
    if (!this.turn.canStart) return;
    const impacts = setDebugUnkillable(this.state.impacts, role, enabled);
    this.currentState = Object.freeze({ ...this.state, impacts });
  }

  grantSpecial(ability: StunAction | ImpactAction, target: CombatRole, stacks: number): boolean {
    if (!this.turn.canStart || !Number.isSafeInteger(stacks) || stacks < 1) return false;
    if (ability.mechanic === 'Cleanse' || ability.mechanic === 'SelfCleanse') return false;
    if (!this.acceptsImpact(target, ability.mechanic)) return false;
    if (ability.mechanic === 'stun') {
      if (target !== 'opponent') return false;
      this.currentState = enqueueStun(this.state, { spins: stacks, slotsMultiplier: ability.stunSlotsMultiplier });
    } else {
      this.currentState = addImpact(this.state, { kind: ability.mechanic, target, stacks });
    }
    return true;
  }

  castAbility(ability: CombatAbility, multiplier: 1 | 2 | 3 = 1) {
    if (!this.acceptsAbility(ability)) return null;
    return this.castAbilities([{ ability, count: 1 }], multiplier);
  }

  // Repeated casts are separate applications, not a larger reel combo.
  castAbilities(entries: readonly { ability: CombatAbility; count: number }[], multiplier = 1) {
    if (!this.turn.canStart) return null;
    let state = this.state;
    const events: EffectEvent[] = [];
    for (const { ability, count } of entries) {
      if (!Number.isSafeInteger(count) || count < 1) throw new RangeError('Invalid application count');
      if (!this.acceptsAbility(ability)) continue;
      for (let i = 0; i < count; i++) {
        const frame = castOnce(state, ability, multiplier);
        events.push(...frame.events);
        state = frame.state;
      }
    }
    this.updateParticipants(state);
    return events;
  }

  allocate(stat: PrimaryStat): boolean {
    if (!this.turn.canEditStats) return false;
    const next = upgradePlayer(this.state, stat);
    if (!next) return false;
    this.updateParticipants(refreshDynamic(next));
    return true;
  }

  setInventorySlot(slot: InventorySlot, id: string | null): boolean {
    if (!this.turn.canStart) return false;
    const inventory = assignItem(this.catalog, this.state.player.inventory, slot, id);
    if (inventory === this.state.player.inventory) return true;
    if (trinketSlots.some(key => key === slot)) {
      const player = Object.freeze({ ...this.state.player, inventory });
      this.currentState = Object.freeze({ ...this.state, player });
      return true;
    }
    const equipped = equipInventory(this.state, inventory, this.catalog);
    this.updateParticipants(refreshDynamic(equipped));
    return true;
  }

  openItems(): boolean {
    if (!this.turn.canOpenItems) return false;
    this.turnState = { ...this.turnState, phase: 'selectingItem' };
    return true;
  }

  cancelItems(): boolean {
    if (this.turnState.phase !== 'selectingItem') return false;
    this.turnState = { ...this.turnState, phase: 'preparation' };
    return true;
  }

  useItem(slot: TrinketSlot): ItemResult | null {
    if (this.turnState.phase !== 'selectingItem' || !trinketSlots.includes(slot)) return null;
    const id = this.state.player.inventory[slot];
    const card = id && this.catalog.trinkets.get(id);
    if (!card) return null;
    this.turnState = { ...this.turnState, phase: 'usingItem', itemTurn: true };
    const { impacts, cancelled } = checkCancel(this.state, 'player');
    const committed = Object.freeze({ ...this.state, impacts, itemUsedInStun: true });
    const frame = cancelled || !this.acceptsAbility(card.ability)
      ? { state: committed, events: [] } : castOnce(committed, card.ability, 1);
    const result = Object.freeze({
      itemId: card.ID, name: card.Name, cancelled, ...frame, events: Object.freeze(frame.events),
      ...this.endTurn(frame.state, this.state.activeEffects),
    });
    this.record(result);
    return result;
  }

  startSpin(symbols: SpinSymbols, { forced = false } = {}): boolean {
    return this.queueRoll(symbols, false, forced);
  }

  reroll(symbols: SpinSymbols): boolean {
    return this.queueRoll(symbols, true);
  }

  reelStopped(reel: 2 | 3): void {
    this.turnState = stopReel(this.turnState, reel);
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
      // A casket can supply a skill even to a hero with no personal ability.
      const source = this.slotAbility(action.action);
      if (source && !this.acceptsAbility(source)) continue;
      const owner = actor(action.action);
      // Reserve only pre-existing Echo, after Cancel and before any grants or cleanse.
      const hasAction = (action.action !== 'CASKET' || this.casketAbility)
        && (action.action !== 'ENEMY_ABILITY' || this.enemyAbility);
      const echo = hasAction && owner && !state.impacts[owner].Cancel && state.impacts[owner].Echo > 0;
      if (echo) state = Object.freeze({ ...state, impacts: spendImpact(state.impacts, owner, 'Echo') });
      for (let pass = 0; pass < (echo ? 2 : 1); pass++) {
        const effect = this.applyAction(state, action, pass === 1);
        effects.push(effect);
        state = effect.afterAttack.at(-1)?.state ?? effect.state;
      }
    }

    // SMP executions (including echoes) retain their order in the application phase.
    const applications: SpecialFrame[] = [];
    for (const [group, { action, multiplier, cancelled }] of effects.entries()) {
      if (cancelled) continue;
      const source = this.effectSource(action);
      if (!source) continue;
      const { name, icon, message = name } = source;
      const frame = applyEffects(state, source.effects(state, multiplier), multiplier);
      applications.push(Object.freeze({ group, name, icon, message, ...frame }));
      state = frame.state;
    }

    // A cleansed modifier recast in the SMP phase is fresh even if its ID matches.
    const atStart = this.state.activeEffects.filter(old =>
      !effects.some(effect => effect.cleanse?.target === old.target));
    const result = Object.freeze({
      symbols, effects: Object.freeze(effects), applications: Object.freeze(applications),
      ...this.endTurn(state, atStart),
    });
    this.record(result);
    return result;
  }

  private endTurn(state: CombatState, atStart: CombatState['activeEffects']) {
    const phase = advanceEffects(state, { unit: 'turn', atStart });
    const end = this.slotMode === 'stun' ? consumeStunTurn(phase.state) : phase.state;
    this.currentState = this.checkOutcome(end);
    return { overTime: phase.frames, status: this.currentState.status };
  }

  private record(result: TurnResult) {
    this.recentTurns = Object.freeze([...this.recentTurns, result].slice(-TURN_HISTORY_LIMIT));
  }

  private slotAbility(action: SlotSymbol) {
    switch (action) {
      case 'ENV': return this.environmentalEvent;
      case 'ENEMY_ABILITY': return this.enemyAbility;
      case 'ABI': return this.characterAbility;
      case 'CASKET': return this.casketAbility;
    }
  }

  private effectSource(action: SlotSymbol): SpecialAction | undefined {
    const source = this.slotAbility(action);
    if (source && 'effects' in source) return source;
  }

  escape(): EscapePenalty | null {
    if (!this.turn.canStart) return null;
    const { penalty, state } = this.previewEscape();
    const { player } = this.state;
    this.turnState = { ...initialTurn, phase: 'applying' };
    this.currentState = clearEffects(Object.freeze({
      ...state,
      player: withHp(withResources(player, player.xp, player.bld - penalty.bldLoss), player.currentHp - penalty.hpLoss),
      ...noStun,
      status: 'escape',
    }));
    return penalty;
  }

  // The result is calculated atomically on acceptance. Playback consumes the
  // recorded frames with input locked until both phases have finished.
  beginOverTime(): void {
    if (this.turnState.phase === 'applying' || this.turnState.phase === 'usingItem') this.turnState = { ...this.turnState, phase: 'overTime' };
  }

  completeTurn(): void {
    const { phase, itemTurn, wager, frenzy } = this.turnState;
    if (phase === 'applying' || phase === 'usingItem' || phase === 'overTime') {
      // Only a spin spends the prepared modifiers. Items never create a reroll window.
      this.turnState = { ...initialTurn, ...(itemTurn && { wager, frenzy }), phase: 'completed' };
    }
  }

  prepareTurn(): void {
    if (this.turnState.phase === 'completed' && this.state.status === 'ongoing') {
      this.turnState = { ...this.turnState, phase: 'preparation' };
    }
  }

  resetPlayer(template: PlayerEntityInit) {
    if (!this.turn.canEditStats) return;
    const state = this.state;
    const player = createPlayer({ ...template, inventory: state.player.inventory, currentHp: undefined, spentStatPoints: 0, xp: 0, bld: 0 });
    const { str, atk, def, lck, maxHp } = player;
    const reset = Object.freeze({
      ...state, player,
      baseStats: Object.freeze({ ...state.baseStats, player: Object.freeze({ str, atk, def, lck, maxHp }) }),
      bonuses: Object.freeze({ ...state.bonuses, player: Object.freeze({}) }),
      impacts: clearRoleImpacts(state.impacts, 'player'),
      activeEffects: Object.freeze(state.activeEffects.filter(effect => effect.target !== 'player')),
    });
    this.updateParticipants(refreshDynamic(equipInventory(reset, player.inventory, this.catalog)));
  }

  grantResource(key: 'xp' | 'bld', amount: number): void {
    if (!this.turn.canEditStats) return;
    if (!Number.isSafeInteger(amount) || amount < 0) throw new RangeError('Invalid grant');
    const { player } = this.state;
    const updated = withResources(player, player.xp + (key === 'xp' ? amount : 0), player.bld + (key === 'bld' ? amount : 0));
    this.updateParticipants(refreshDynamic(Object.freeze({ ...this.state, player: updated })));
  }

  updatePlayer(patch: PlayerStatEdit): void {
    if (!this.turn.canEditStats) return;
    this.updateParticipants(refreshDynamic(editStats(this.state, patch, {})));
  }

  updateOpponent(patch: OpponentStatEdit): void {
    if (!this.turn.canEditStats) return;
    this.updateParticipants(refreshDynamic(editStats(this.state, {}, patch)));
  }

  restoreHealth(role: CombatRole): number {
    if (!this.turn.canEditStats) return 0;
    const entity = this.state[role];
    this.updateParticipants(refreshDynamic(Object.freeze({ ...this.state, [role]: withHp(entity, entity.maxHp) })));
    return entity.maxHp - entity.currentHp;
  }

  applyEffect(definition: EffectDefinition) {
    return this.applyEffectSet([definition]);
  }

  applyEffectSet(definitions: readonly EffectDefinition[], multiplier = 1) {
    if (!this.turn.canStart) return null;
    const frame = applyEffects(this.state, definitions, multiplier);
    this.updateParticipants(frame.state);
    return frame.events;
  }

  removeEffect(id: string, target: CombatRole) {
    if (!this.turn.canStart) return null;
    const frame = removeEffect(this.state, id, target);
    if (!frame) return null;
    this.updateParticipants(frame.state);
    return frame.events;
  }

  // One-shot grants stay in the snapshot. Passives belong to the loadout and
  // are cast afresh on each attempt, including Rewind.
  private openEncounter(deferred?: DeferredEffects) {
    const events = deferred?.activate(this) ?? [];
    const state = this.state;
    const turn = this.turnState;
    return {
      events: [...events, ...this.applyPassives()],
      rewind: () => {
        this.resetTurn(state, turn);
        this.applyPassives();
      },
    };
  }

  private applyPassives() {
    const queue = new DeferredEffects();
    for (const { ability, count } of this.passives) queue.add(ability, count);
    return queue.activate(this);
  }

  captureStart() {
    if (this.pending || this.history.length || !this.turn.canEditStats) {
      throw new Error('Expected the start of an encounter');
    }
    return this.opening;
  }

  private resetTurn(state: CombatState, turn: TurnState) {
    this.reward = undefined;
    this.settled = false;
    this.currentState = state;
    this.pending = null;
    this.turnState = turn;
    this.recentTurns = Object.freeze([]);
  }

  restart({ keepStats = false, deferred }: { keepStats?: boolean; deferred?: DeferredEffects } = {}): void {
    const clean = clearEffects(this.state);
    const { player, opponent } = clean;
    this.resetTurn(keepStats ? Object.freeze({
      ...this.initialState,
      ...initialStats(withHp({ ...player, ...clean.baseStats.player }, player.maxHp),
        withHp(opponent, opponent.maxHp), undefined, this.catalog),
      impacts: this.initialState.impacts,
      ...noStun,
      status: 'ongoing',
    }) : this.initialState, initialTurn);
    this.opening = this.openEncounter(deferred);
  }

  private queueRoll(symbols: SpinSymbols, reroll: boolean, forced = false): boolean {
    const next = beginRoll(this.turnState, this.turn, reroll);
    if (!next) return false;
    const allowed: SlotSymbol[] = forced && symbols[0] === 'BLANK'
      ? ['BLANK'] : this.slotDistribution.entries.map(entry => entry.symbol);
    if (symbols.length !== 3 || symbols.some((symbol) => !allowed.includes(symbol))) {
      throw new RangeError(`Spin must use three symbols from the ${this.slotMode} slot set`);
    }
    this.pending = Object.freeze([...symbols] as const);
    this.turnState = next.state;
    if (next.cost) this.spendBlood(next.cost);
    return true;
  }

  private spendBlood(cost: number): void {
    const player = Object.freeze({ ...this.state.player, bld: this.state.player.bld - cost });
    this.currentState = refreshDynamic(Object.freeze({ ...this.state, player }));
  }

  private get bounty() { return { xp: this.xpBounty, bld: this.bldBounty }; }

  private checkOutcome(state: CombatState, status = getStatus(state.player, state.opponent)): CombatState {
    if (status === 'ongoing' || state.status !== 'ongoing') return state;
    const finished = clearEffects(Object.freeze({ ...state, status }));
    if (status !== 'victory' || (!this.xpBounty && !this.bldBounty)) return finished;
    const { player, granted } = credit(finished.player, this.bounty);
    return Object.freeze({ ...finished, player, victoryXp: granted.xp, victoryBld: granted.bld });
  }

  forceVictory() {
    if (!this.turn.canStart) return false;
    this.updateParticipants(this.checkOutcome(this.state, 'victory'));
    return true;
  }

  beginRewards(random = Math.random) {
    if (this.reward || this.state.status !== 'victory' || !this.turn.canEditStats) return;
    this.reward = new RewardSession({
      player: this.state.player, bounty: this.bounty, catalog: this.catalog, rules: this.rules,
      granted: { xp: this.state.victoryXp ?? 0, bld: this.state.victoryBld ?? 0 },
    }, random);
    return this.reward;
  }

  finishRewards(session: RewardSession) {
    if (this.settled || session !== this.reward || session.turn.phase !== 'completed') return false;
    this.settled = true;
    const state = Object.freeze({ ...this.state, player: session.player });
    this.currentState = equipInventory(state, session.player.inventory, this.catalog);
    return true;
  }

  private updateParticipants(state: CombatState): void {
    this.currentState = this.checkOutcome(state);
    if (this.state.status !== 'ongoing') this.turnState = { ...initialTurn, phase: 'completed' };
  }

  private applyAction(state: CombatState, action: SpinAction, echoed: boolean): SpinEffect {
    const owner = actor(action.action);
    const { impacts, cancelled } = checkCancel(state, owner);
    const resolved: ActionEffect = cancelled ? {} : this.resolveAction(state, action);
    const { hp, special, recovery, xpGain = 0, bldGain = 0 } = resolved;
    const result = special ? executeSpecial(state, special, action.multiplier) : undefined;
    let next: CombatState = cancelled ? Object.freeze({ ...state, impacts }) : result?.state ?? state;
    let ignoredDef = false;
    let pierced = false;
    let reflections = 0;
    let shieldChange = 0;
    let hpChange = 0;
    let saved = false;
    let targetId: string | null = null;

    if (hp) {
      const attacker = opposite(hp.role);
      ignoredDef = next.impacts[attacker].IgnoreDef > 0;
      pierced = next.impacts[attacker].Piercing > 0;
      const spent = spendImpact(spendImpact(next.impacts, attacker, 'IgnoreDef'), attacker, 'Piercing');
      const hit = takeDamage({ ...next, impacts: spent }, hp.role, hp.damage, ignoredDef, pierced);
      next = hit.state;
      hpChange = hit.change;
      saved = hit.saved;
      targetId = state[hit.recipient].id;
      reflections = hit.reflections;
      shieldChange = next[hit.recipient].shld - state[hit.recipient].shld;
    }
    const refreshEvents: EffectEvent[] = [];
    if (recovery) {
      const { player } = next;
      const healed = player.currentHp < player.maxHp
        ? withHp(player, player.currentHp + recovery)
        : grantShield(player, recovery, 'Подлечиться');
      targetId = player.id;
      hpChange = healed.currentHp - player.currentHp;
      shieldChange = healed.shld - player.shld;
      next = refreshDynamic(Object.freeze({ ...next, player: healed }), refreshEvents);
    }
    if (xpGain || bldGain) {
      const rewarded = withResources(next.player, next.player.xp + xpGain, next.player.bld + bldGain);
      next = refreshDynamic(Object.freeze({ ...next, player: rewarded }), refreshEvents);
    }
    const attack = hp ? advanceEffects(Object.freeze(next), {
      unit: 'attack', attacker: opposite(hp.role),
    }) : undefined;
    const afterAttack = attack?.frames ?? Object.freeze([]);
    if (attack && !afterAttack.length) next = attack.state;
    return Object.freeze({
      ...action, echoed, ignoredDef, pierced, stunSpins: result?.stunSpins ?? 0, hpChange, targetId, afterAttack,
      cancelled, saved, refreshEvents: Object.freeze(refreshEvents), impact: result?.impact, cleanse: result?.cleanse, reflections, shieldChange,
      xpGain: next.player.xp - state.player.xp,
      bldGain: next.player.bld - state.player.bld,
      state: Object.freeze(next),
    });
  }

  private resolveAction(state: CombatState, { action, multiplier }: SpinAction): ActionEffect {
    const { player, opponent } = state;
    const stunBonus = state.stunQueue[0]?.slotsMultiplier ?? 1;
    const stunReward = stunBonus * multiplier;
    switch (action) {
      case 'ATK':
      case 'POWER_ATK': {
        const atk = player.atk + (action === 'POWER_ATK' ? stunBonus : 0);
        return { hp: { role: 'opponent', damage: atk * multiplier } };
      }
      case 'DMG':
        return { hp: { role: 'player', damage: opponent.atk * multiplier } };
      case 'ABI':
      case 'ENEMY_ABILITY':
      case 'CASKET': {
        const ability = this.slotAbility(action);
        return ability && 'mechanic' in ability ? { special: ability } : {};
      }
      case 'StunHeal':
        return { recovery: stunReward };
      case 'XP':
        return { xpGain: stunReward };
      case 'BLD':
        return { bldGain: this.rules.bloodPerSymbol * stunReward };
      case 'ENV':
        return {};
    }
  }
}
