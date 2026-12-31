export const slotWeights = {
  normal: {
    ATK: 400,
    CASKET: 50,
    ABI: 50,
    DMG: 400,
    ENEMY_ABILITY: 50,
    ENV: 50,
  },
  stun: {
    XP: 25,
    BLD: 25,
    POWER_ATK: 25,
    StunHeal: 25,
  },
} as const;

export const luckConfig = {
  attack: { step: 10, minimum: 150 },
  ability: { step: 5, minimum: 25 },
} as const;

export type SlotMode = keyof typeof slotWeights;
export type SlotSymbol = keyof typeof slotWeights.normal | keyof typeof slotWeights.stun;
export type SpinSymbols = readonly [SlotSymbol, SlotSymbol, SlotSymbol];
export type ReelCount = 1 | 2 | 3;

export const symbolsByMode = {
  normal: Object.keys(slotWeights.normal) as (keyof typeof slotWeights.normal)[],
  stun: Object.keys(slotWeights.stun) as (keyof typeof slotWeights.stun)[],
} satisfies Record<SlotMode, readonly SlotSymbol[]>;
