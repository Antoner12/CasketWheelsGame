import { withResources, XP_PER_LEVEL, type PlayerEntity } from '../combat/entity.ts';
import { receiveItem, type InventoryCatalog } from '../combat/inventory.ts';
import { drawSymbol, spin } from '../combat/slots.ts';
import { resolveGroups } from '../combat/spin-rules.ts';
import { beginRoll, defaultTurnRules, getTurnInfo, initialTurn, purchaseModifier, stopReel,
  type Modifier, type TurnRules, type TurnState } from '../combat/turn.ts';
import { rewardPool, rewardSlots, treasurePool, treasures, type RewardRoll } from './cards.ts';

export interface Resources { readonly xp: number; readonly bld: number }
export interface Drop {
  readonly id: typeof treasures[number]['symbol'];
  readonly reward: 'xp' | 'bld' | 'item';
  readonly amount: number;
  readonly itemId?: string;
}

export function credit(player: PlayerEntity, grant: Resources) {
  const updated = withResources(player, player.xp + grant.xp, player.bld + grant.bld);
  return { player: updated, granted: { xp: updated.xp - player.xp, bld: updated.bld - player.bld } };
}

export interface RewardContext {
  player: PlayerEntity; // Snapshot after the guaranteed bounty.
  bounty: Resources;
  granted: Resources;
  catalog: InventoryCatalog;
  rules?: TurnRules;
}

export class RewardSession {
  private state: TurnState = initialTurn;
  private pending?: RewardRoll;
  private current: PlayerEntity;
  private rates: Resources;
  private readonly random: () => number;
  readonly context: RewardContext;
  readonly pool: ReturnType<typeof treasurePool>;

  constructor(context: RewardContext, random = Math.random) {
    this.context = context;
    this.current = context.player;
    this.rates = context.bounty;
    this.pool = treasurePool(context.catalog);
    this.random = random;
  }

  get player() { return this.current; }
  get bounty() { return this.rates; }
  get turn() {
    return getTurnInfo(this.state, this.context.rules ?? defaultTurnRules, this.current.bld, true, false);
  }

  edit(key: 'xp' | 'bld' | 'blood' | 'level', value: number) {
    if (!this.turn.canStart || !Number.isSafeInteger(value) || value < (key === 'level' ? 1 : 0)) return false;
    const p = this.current;
    if (key === 'blood') this.current = withResources(p, p.xp, value);
    else if (key === 'level') {
      const xp = (value - 1) * XP_PER_LEVEL + p.xp % XP_PER_LEVEL;
      if (!Number.isSafeInteger(xp)) return false;
      this.current = withResources(p, xp, p.bld);
    } else this.rates = { ...this.rates, [key]: value };
    return true;
  }

  activate(key: Modifier) {
    const purchase = purchaseModifier(this.state, this.turn, key);
    if (!purchase) return false;
    this.state = purchase.state;
    this.current = withResources(this.current, this.current.xp, this.current.bld - purchase.cost);
    return true;
  }

  roll(reroll = false, forced?: RewardRoll) {
    const next = beginRoll(this.state, this.turn, reroll);
    if (!next) return;
    const symbols = forced ?? spin(rewardPool, this.random);
    if (symbols.length !== 3 || symbols.some(symbol => !rewardSlots.some(slot => slot.symbol === symbol))) {
      throw new RangeError('Expected three reward symbols');
    }
    this.pending = Object.freeze([...symbols] as const);
    this.state = next.state;
    this.current = withResources(this.current, this.current.xp, this.current.bld - next.cost);
    return this.pending;
  }

  reelStopped(reel: 2 | 3) { this.state = stopReel(this.state, reel); }

  // Settle all groups and independent draws before publishing a single new player snapshot.
  accept() {
    if (this.state.phase !== 'awaiting' || !this.pending) return;
    const { level } = this.current;
    const { catalog } = this.context;
    const groups = resolveGroups(this.pending, this.state);
    const grant = { xp: 0, bld: 0 };
    const drops: Drop[] = [];
    let inventory = this.current.inventory;
    for (const { action, multiplier } of groups) {
      const { kind } = rewardSlots.find(slot => slot.symbol === action)!;
      if (kind !== 'treasure') {
        grant[kind] += this.rates[kind] * multiplier;
        continue;
      }
      for (let i = 0; i < multiplier; i++) {
        const id = drawSymbol(this.pool, this.random);
        const card = treasures.find(t => t.symbol === id)!;
        if ('perLevel' in card) {
          const amount = card.perLevel * level;
          grant[card.kind] += amount;
          drops.push({ id, reward: card.kind, amount });
        } else {
          const ids = [...catalog[card.kind].keys()];
          const itemId = ids[Math.floor(this.random() * ids.length)];
          inventory = receiveItem(catalog, inventory, itemId);
          drops.push({ id, reward: 'item', amount: 1, itemId });
        }
      }
    }
    const result = credit({ ...this.current, inventory }, grant);
    this.current = result.player;
    this.pending = undefined;
    this.state = { ...this.state, phase: 'completed' };
    return { ...result, drops, groups };
  }
}
