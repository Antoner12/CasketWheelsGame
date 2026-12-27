import type { CombatEntity } from './entity.ts';

export interface ShieldChunk {
  readonly id: string;
  readonly order: number;
  readonly source: string;
  readonly effectId?: string;
  readonly initial: number;
  readonly remaining: number;
  readonly spent?: number;
  /** Finite Once stacks expire oldest first, independently of LIFO damage. */
  readonly expiresIn?: number;
  readonly layerSize?: number;
  readonly temporary: boolean;
  /** A cleansed source no longer ticks, but its grants keep their original clock. */
  readonly detachedUnit?: 'turn' | 'attack';
}

export const emptyShield = { shld: 0, shieldChunks: Object.freeze([]) as readonly ShieldChunk[], shieldSerial: 0 };

function update<T extends CombatEntity>(entity: T, chunks: ShieldChunk[], serial = entity.shieldSerial): T {
  return Object.freeze({
    ...entity, shieldSerial: serial, shieldChunks: Object.freeze(chunks),
    shld: chunks.reduce((sum, chunk) => sum + chunk.remaining, 0),
  });
}

export function grantShield<T extends CombatEntity>(
  entity: T, amount: number, source: string, effectId?: string, temporary = false, layers?: { size: number; count?: number; last?: number },
): T {
  let serial = entity.shieldSerial;
  const chunks = [...entity.shieldChunks];
  const count = layers ? (layers.count ?? Math.ceil(amount / layers.size)) : 1;
  // Represent unusually large editor inputs as one contiguous range of equal layers.
  const entries = count > 1000 ? 1 : count;
  for (let i = 0; i < entries; i++) {
    const initial = entries === 1 ? amount : layers!.size;
    const expiresIn = layers?.last === undefined ? undefined : layers.last - count + i + 1;
    serial++;
    chunks.push(Object.freeze({ id: `${entity.id}:${serial}`, order: serial, source, effectId, initial, remaining: initial,
      temporary, expiresIn, layerSize: layers?.size }));
  }
  return update(entity, chunks, serial);
}

export function spendShield<T extends CombatEntity>(entity: T, amount: number): T {
  const chunks = [...entity.shieldChunks];
  while (amount > 0 && chunks.length) {
    const chunk = chunks.pop()!;
    const used = Math.min(amount, chunk.remaining);
    if (used < chunk.remaining) chunks.push(Object.freeze({
      ...chunk, remaining: chunk.remaining - used,
      ...(chunk.spent !== undefined && { spent: chunk.spent + used }),
    }));
    amount -= used;
  }
  return update(entity, chunks);
}

export function expireShield<T extends CombatEntity>(entity: T, effectId: string, all: boolean): T {
  const chunks: ShieldChunk[] = [];
  for (const chunk of entity.shieldChunks) {
    if (!chunk.temporary || chunk.effectId !== effectId) {
      chunks.push(chunk);
      continue;
    }
    if (all) continue;
    const next = ageChunk(chunk);
    if (next) chunks.push(next);
  }
  return update(entity, chunks);
}

function ageChunk(chunk: ShieldChunk) {
  if (chunk.expiresIn === undefined) return chunk;
  if (chunk.expiresIn > 1) return Object.freeze({ ...chunk, expiresIn: chunk.expiresIn - 1 });
  if (chunk.layerSize && chunk.remaining > chunk.layerSize) {
    return Object.freeze({ ...chunk, remaining: chunk.remaining - chunk.layerSize });
  }
}

// Detaching also prevents a later cast with the same ID from resizing these grants.
export function detachShield<T extends CombatEntity>(
  entity: T, id: string, unit: 'attack' | 'turn', lifetime: number | undefined,
): T {
  const chunks = entity.shieldChunks.map(chunk => {
    if (!chunk.temporary || chunk.effectId !== id) return chunk;
    const expiresIn = chunk.layerSize === undefined ? lifetime : chunk.expiresIn;
    return Object.freeze({ ...chunk, effectId: undefined, expiresIn, detachedUnit: unit });
  });
  return update(entity, chunks);
}

export function advanceDetachedShields<T extends CombatEntity>(entity: T, unit: 'attack' | 'turn'): T {
  if (!entity.shieldChunks.some(c => c.detachedUnit === unit && c.expiresIn !== undefined)) return entity;
  const chunks: ShieldChunk[] = [];
  for (const chunk of entity.shieldChunks) {
    const next = chunk.detachedUnit === unit ? ageChunk(chunk) : chunk;
    if (next) chunks.push(next);
  }
  return update(entity, chunks);
}

// Resize surviving temporary grants in place. Keep their LIFO order and damage
// history, even if a smaller capacity temporarily hides the remaining shield.
export function resizeShield<T extends CombatEntity>(entity: T, id: string, value: number): T {
  const chunks = entity.shieldChunks.map(chunk => {
    if (!chunk.temporary || chunk.effectId !== id) return chunk;
    const spent = chunk.spent ?? chunk.initial - chunk.remaining;
    const layers = chunk.layerSize ? Math.ceil(chunk.initial / chunk.layerSize) : 1;
    const initial = Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, value) * layers);
    return Object.freeze({ ...chunk, initial, spent, remaining: Math.max(0, initial - spent),
      layerSize: chunk.layerSize === undefined ? undefined : value });
  });
  return update(entity, chunks);
}
