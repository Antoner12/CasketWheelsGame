import type { CombatRole } from './entity.ts';

export const impactKinds = ['Cancel', 'Reflection'] as const;
export type Impact = typeof impactKinds[number];
export type ImpactStacks = Readonly<Record<CombatRole, Readonly<Record<Impact, number>>>>;

const empty = Object.freeze({ Cancel: 0, Reflection: 0 });
export const emptyImpacts: ImpactStacks = Object.freeze({ player: empty, opponent: empty });

export function opposite(role: CombatRole): CombatRole {
  return role === 'player' ? 'opponent' : 'player';
}

export function impactTarget(kind: Impact, caster: CombatRole) {
  return kind === 'Cancel' ? opposite(caster) : caster;
}

function setCount(stacks: ImpactStacks, role: CombatRole, kind: Impact, value: number): ImpactStacks {
  return Object.freeze({ ...stacks, [role]: Object.freeze({ ...stacks[role], [kind]: value }) });
}

export function grantImpact(stacks: ImpactStacks, role: CombatRole, kind: Impact, amount: number) {
  if (!Number.isSafeInteger(amount) || amount < 1) throw new RangeError('Invalid impact amount');
  return setCount(stacks, role, kind, Math.min(Number.MAX_SAFE_INTEGER, stacks[role][kind] + amount));
}

export function cancelAction(stacks: ImpactStacks, role: CombatRole) {
  const count = stacks[role].Cancel;
  return count ? setCount(stacks, role, 'Cancel', count - 1) : stacks;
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
