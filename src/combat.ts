export const MAX_HP = 10;
export const SYMBOLS = ['ATK', 'DMG', 'HEAL', 'MISS'] as const;

export type SlotSymbol = (typeof SYMBOLS)[number];
export type Roll = readonly [SlotSymbol, SlotSymbol, SlotSymbol];
export type Outcome = 'win' | 'loss' | 'draw' | 'ongoing';

export interface Health {
  player: number;
  enemy: number;
}

export const EFFECTS = {
  ATK: { player: 0, enemy: -2, label: '−2 врагу', color: '#ffc279' },
  DMG: { player: -2, enemy: 0, label: '−2 себе', color: '#ff8797' },
  HEAL: { player: 1, enemy: 0, label: '+1 себе', color: '#a8e8ad' },
  MISS: { player: 0, enemy: 0, label: 'Промах', color: '#a9a7bc' },
} satisfies Record<SlotSymbol, Health & { label: string; color: string }>;

export function randomSymbol(): SlotSymbol {
  return SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)];
}

export function resolveRoll(health: Health, roll: Roll): Health {
  let { player, enemy } = health;
  for (const symbol of roll) {
    player += EFFECTS[symbol].player;
    enemy += EFFECTS[symbol].enemy;
  }

  return {
    player: Math.max(0, Math.min(MAX_HP, player)),
    enemy: Math.max(0, enemy),
  };
}

export function getOutcome({ player, enemy }: Health): Outcome {
  if (player === 0 && enemy === 0) return 'draw';
  if (enemy === 0) return 'win';
  if (player === 0) return 'loss';
  return 'ongoing';
}
