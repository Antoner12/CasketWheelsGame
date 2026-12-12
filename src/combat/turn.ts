export const defaultTurnRules = Object.freeze({
  wagerCost: 10,
  frenzyCost: 30,
  combinationSurcharge: 10,
  rerollCost: 10,
  rerollFactor: 2,
  rerollWindowMs: 1000,
  escapeDamageMultiplier: 2,
  escapeBloodMultiplier: 2,
  bloodPerSymbol: 10,
});

export type TurnRules = { readonly [K in keyof typeof defaultTurnRules]: number };
export type Modifier = 'wager' | 'frenzy';
export type Modifiers = Readonly<Record<Modifier, boolean>>;
export type TurnPhase = 'preparation' | 'spinning' | 'awaiting' | 'applying' | 'completed';
export type AbilityStatus = 'available' | 'active' | 'unaffordable' | 'locked';

export interface TurnState extends Modifiers {
  readonly phase: TurnPhase;
  readonly rerollCount: number;
  readonly secondStopped: boolean;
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

export function getTurnInfo(turn: TurnState, rules: TurnRules, blood: number, ongoing: boolean) {
  const canStart = ongoing && turn.phase === 'preparation';
  const rerollOpen = ongoing && (turn.phase === 'awaiting' || (turn.phase === 'spinning' && turn.secondStopped));

  function ability(cost: number, enabled: boolean, active = false) {
    const status: AbilityStatus = active ? 'active' : !enabled ? 'locked'
      : blood < cost ? 'unaffordable' : 'available';
    return { cost, status };
  }

  return {
    phase: turn.phase,
    canStart,
    canEditStats: turn.phase === 'preparation' || (!ongoing && turn.phase === 'completed'),
    wager: ability(rules.wagerCost + (turn.frenzy ? rules.combinationSurcharge : 0), canStart, turn.wager),
    frenzy: ability(rules.frenzyCost + (turn.wager ? rules.combinationSurcharge : 0), canStart, turn.frenzy),
    reroll: ability(rules.rerollCost * rules.rerollFactor ** turn.rerollCount, rerollOpen),
    rerollCount: turn.rerollCount,
    rerollWindowMs: rules.rerollWindowMs,
  };
}

export type TurnInfo = ReturnType<typeof getTurnInfo>;
