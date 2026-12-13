import type { Attribute } from '../../combat/battle-stats';
import type { ActiveEffect, EffectEvent } from '../../combat/over-time';

export const attributes: Record<Attribute, { label: string; icon: string }> = {
  currentHp: { label: 'HP', icon: '♥' },
  maxHp: { label: 'макс. HP', icon: '♡' },
  str: { label: 'STR', icon: '💪' },
  lck: { label: 'LCK', icon: '🍀' },
  def: { label: 'DEF', icon: '🛡️' },
  atk: { label: 'ATK', icon: '⚔️' },
  xp: { label: 'XP', icon: '🤔' },
  bld: { label: 'BLD', icon: '🩸' },
};

export function signed(value: number) {
  return value > 0 ? `+${value}` : value < 0 ? `−${-value}` : '0';
}

export function remaining(effect: ActiveEffect) {
  return effect.infinite ? '∞' : String(effect.remaining);
}

export function effectIcon(effect: ActiveEffect) {
  const badge = document.createElement('span');
  badge.className = 'effect-icon';
  badge.setAttribute('role', 'img');
  const label = attributes[effect.attribute].label;
  const time = effect.infinite ? 'до конца боя' : `осталось ходов ${remaining(effect)}`;
  badge.title = `${effect.name} · ${signed(effect.value)} ${label} · ${time}`;
  badge.setAttribute('aria-label', badge.title);
  const count = document.createElement('strong');
  count.textContent = remaining(effect);
  badge.append(effect.icon, count);
  return badge;
}

const turns = new Intl.PluralRules('ru');

function duration(effect: ActiveEffect) {
  if (effect.infinite) return 'до конца боя';
  const form = turns.select(effect.remaining);
  return `${effect.remaining} ${form === 'one' ? 'ход' : form === 'few' ? 'хода' : 'ходов'}`;
}

function describe({ effect, kind, change }: EffectEvent) {
  const label = attributes[effect.attribute].label;
  const amount = `${signed(change)} ${label}`;
  if (kind === 'extend') return `продление до ${duration(effect)}`;
  if (kind === 'apply' && effect.frequency === 'everyTurn') return duration(effect);
  if (kind === 'apply' && effect.restore) return `${amount} на ${duration(effect)}`;
  if (kind === 'expire') return change ? `возврат ${amount}` : '';
  return amount;
}

export function describeApplication(events: readonly EffectEvent[]) {
  const forRole = (role: ActiveEffect['target']) =>
    events.filter((e) => e.effect.target === role).map(describe).join(', ');
  const player = forRole('player');
  const enemy = forRole('opponent');
  if (!enemy) return player;
  if (!player) return `врагу ${enemy}`;
  return player === enemy ? `обоим ${player}` : `игроку ${player}, врагу ${enemy}`;
}

export function describeTick(event: EffectEvent) {
  const text = describe(event);
  const target = event.effect.target === 'opponent' ? 'врагу ' : '';
  return text && `${event.effect.icon} ${target}${text}`;
}
