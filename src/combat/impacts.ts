import type { CombatRole } from './entity.ts';

export const impactKinds = ['Cancel', 'Reflection', 'Echo', 'IgnoreDef', 'Piercing', 'AbiSwap', 'Unkillable'] as const;
export type Impact = typeof impactKinds[number];
export const cleanseKinds = ['SelfCleanse', 'Cleanse'] as const;
export type Cleanse = typeof cleanseKinds[number];
type RoleImpacts = Readonly<Record<Impact, number> & { debugUnkillable?: true }>;
export type ImpactStacks = Readonly<Record<CombatRole, RoleImpacts>>;

const empty = Object.freeze({ Cancel: 0, Reflection: 0, Echo: 0, IgnoreDef: 0, Piercing: 0, AbiSwap: 0, Unkillable: 0 });
export const emptyImpacts: ImpactStacks = Object.freeze({ player: empty, opponent: empty });

export function opposite(role: CombatRole): CombatRole {
  return role === 'player' ? 'opponent' : 'player';
}

export function impactTarget(kind: Impact | Cleanse, caster: CombatRole) {
  return kind === 'Cancel' || kind === 'Cleanse' ? opposite(caster) : caster;
}

export function canReceiveImpact(kind: Impact | Cleanse | 'stun', hasAbility: boolean) {
  return kind !== 'AbiSwap' || hasAbility;
}

export function setDebugUnkillable(stacks: ImpactStacks, role: CombatRole, enabled: boolean): ImpactStacks {
  const { debugUnkillable, ...regular } = stacks[role];
  if (!!debugUnkillable === enabled) return stacks;
  const next = enabled ? { ...regular, debugUnkillable: true as const } : regular;
  return Object.freeze({ ...stacks, [role]: Object.freeze(next) });
}

export function clearRoleImpacts(stacks: ImpactStacks, role: CombatRole): ImpactStacks {
  const next = stacks[role].debugUnkillable ? Object.freeze({ ...empty, debugUnkillable: true as const }) : empty;
  return Object.freeze({ ...stacks, [role]: next });
}

function setCount(stacks: ImpactStacks, role: CombatRole, kind: Impact, value: number): ImpactStacks {
  return Object.freeze({ ...stacks, [role]: Object.freeze({ ...stacks[role], [kind]: value }) });
}

export function grantImpact(stacks: ImpactStacks, role: CombatRole, kind: Impact, amount: number) {
  if (!Number.isSafeInteger(amount) || amount < 1) throw new RangeError('Invalid impact amount');
  const limit = kind === 'AbiSwap' ? 1 : Number.MAX_SAFE_INTEGER;
  return setCount(stacks, role, kind, Math.min(limit, stacks[role][kind] + amount));
}

export function spendImpact(stacks: ImpactStacks, role: CombatRole, kind: Impact) {
  const count = stacks[role][kind];
  return count ? setCount(stacks, role, kind, count - 1) : stacks;
}

export function redirectDamage(impacts: ImpactStacks, original: CombatRole) {
  const other = opposite(original);
  const a = impacts[original].Reflection;
  if (!a) return { impacts, recipient: original, reflections: 0 };

  // Each pair of interceptions returns the packet to its starting side.
  // Resolve pairs in constant time even for very large debugger inputs.
  const b = impacts[other].Reflection;
  const pairs = Math.min(a, b);
  const last = Number(a > b);
  impacts = setCount(impacts, original, 'Reflection', a - pairs - last);
  if (pairs) impacts = setCount(impacts, other, 'Reflection', b - pairs);
  return { impacts, recipient: last ? other : original, reflections: pairs * 2 + last };
}
