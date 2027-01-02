export const defaultTurnRules = Object.freeze({
  wagerCost: 10,
  frenzyCost: 30,
  combinationSurcharge: 10,
  rerollCost: 10,
  rerollFactor: 2,
  rerollWindowMs: 750,
  unaffordableRerollWindowMs: 500,
  escapeDamageMultiplier: 2,
  escapeBloodMultiplier: 2,
  bloodPerSymbol: 10,
});

export type TurnRules = { readonly [K in keyof typeof defaultTurnRules]: number };
export type Modifier = 'wager' | 'frenzy';
export type Modifiers = Readonly<Record<Modifier, boolean>>;
export type TurnPhase = 'preparation' | 'selectingItem' | 'usingItem' | 'spinning' | 'awaiting' | 'applying' | 'overTime' | 'completed';
export type AbilityStatus = 'available' | 'active' | 'unaffordable' | 'locked';

export interface TurnState extends Modifiers {
  readonly phase: TurnPhase;
  readonly rerollCount: number;
  readonly secondStopped: boolean;
  readonly itemTurn?: true;
}

export const initialTurn: TurnState = Object.freeze({
  phase: 'preparation', wager: false, frenzy: false, rerollCount: 0, secondStopped: false,
});

export function configureTurn(overrides: Partial<TurnRules>): TurnRules {
  const rules = { ...defaultTurnRules, ...overrides };
  for (const [name, value] of Object.entries(rules)) {
    if (!Number.isSafeInteger(value) || value < 0 || (name === 'rerollFactor' && value < 1)) {
      throw new RangeError(`Invalid turn rule: ${name}`);
    }
  }
  return Object.freeze(rules);
}

export function getTurnInfo(turn: TurnState, rules: TurnRules, blood: number, ongoing: boolean, itemsAvailable: boolean) {
  const canStart = ongoing && turn.phase === 'preparation';
  const modifiers = Number(turn.wager) + Number(turn.frenzy);
  const rerollCost = rules.rerollCost * rules.rerollFactor ** (modifiers + turn.rerollCount);
  const rerollOpen = ongoing && (turn.phase === 'awaiting' || (turn.phase === 'spinning' && turn.secondStopped));

  function ability(cost: number, enabled: boolean, active = false) {
    const status: AbilityStatus = active ? 'active' : !enabled ? 'locked'
      : blood < cost ? 'unaffordable' : 'available';
    return { cost, status };
  }

  return {
    phase: turn.phase,
    canStart,
    canOpenItems: canStart && itemsAvailable,
    canEditStats: turn.phase === 'preparation' || (!ongoing && turn.phase === 'completed'),
    wager: ability(rules.wagerCost + (turn.frenzy ? rules.combinationSurcharge : 0), canStart, turn.wager),
    frenzy: ability(rules.frenzyCost + (turn.wager ? rules.combinationSurcharge : 0), canStart, turn.frenzy),
    reroll: ability(rerollCost, rerollOpen),
    rerollCount: turn.rerollCount,
    rerollWindowMs: blood >= rerollCost ? rules.rerollWindowMs : rules.unaffordableRerollWindowMs,
  };
}

export type TurnInfo = ReturnType<typeof getTurnInfo>;

export function purchaseModifier(state: TurnState, info: TurnInfo, key: Modifier) {
  if (info[key].status !== 'available') return null;
  return { state: { ...state, [key]: true }, cost: info[key].cost };
}

export function beginRoll(state: TurnState, info: TurnInfo, reroll: boolean) {
  if (reroll ? info.reroll.status !== 'available' : !info.canStart) return null;
  return {
    state: { ...state, phase: 'spinning' as const, secondStopped: false, rerollCount: state.rerollCount + Number(reroll) },
    cost: reroll ? info.reroll.cost : 0,
  };
}

export function stopReel(state: TurnState, reel: 2 | 3): TurnState {
  if (state.phase !== 'spinning') return state;
  return reel === 2 ? { ...state, secondStopped: true } : { ...state, phase: 'awaiting' };
}
