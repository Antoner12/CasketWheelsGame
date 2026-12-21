import type { Attribute } from '../../combat/battle-stats';
import { magnitude } from '../../combat/over-time.ts';
import type { ActiveEffect, EffectEvent } from '../../combat/over-time.ts';

export const attributes: Record<Attribute, { label: string; icon: string }> = {
  currentHp: { label: 'HP', icon: '♥' },
  shld: { label: 'SHLD', icon: '◈' },
  lck: { label: 'LCK', icon: '♣' },
  def: { label: 'DEF', icon: '🛡︎' },
  atk: { label: 'ATK', icon: '⚔︎' },
  xp: { label: 'XP', icon: '★' },
  bld: { label: 'BLD', icon: '♦' },
};

export function signed(value: number) {
  return value > 0 ? `+${value}` : value < 0 ? `−${-value}` : '0';
}

export function remaining(effect: ActiveEffect) {
  return String(effect.stacks) + (effect.infiniteStacks ? '∞' : '');
}

export function stackInfo(effect: ActiveEffect) {
  return `Стаков ${effect.stacks} · Отсчёт за ${effect.unit === 'turn' ? 'ход' : 'атаку'} · Бесконечных ${effect.infiniteStacks}`;
}

export function statusText(effect: ActiveEffect) {
  const stat = attributes[effect.attribute].label;
  const extra = effect.infiniteStacks ? `\nБесконечных стаков: ${effect.infiniteStacks}` : '';
  return `${effect.name}\n${stat} ${signed(magnitude(effect))}${extra}`;
}

export function effectIcon(effect: ActiveEffect) {
  const badge = document.createElement('button');
  badge.type = 'button';
  badge.className = 'effect-icon';
  badge.dataset.sign = effect.value < 0 ? 'negative' : 'positive';
  const { icon } = attributes[effect.attribute];
  const info = document.createElement('span');
  info.className = 'effect-tooltip';
  info.textContent = statusText(effect);
  badge.setAttribute('aria-label', info.textContent);
  const count = document.createElement('strong');
  count.textContent = String(effect.stacks);
  badge.append(icon, count, info);
  badge.onclick = () => badge.focus({ preventScroll: true });
  badge.onkeydown = (event) => { if (event.key === 'Escape') badge.blur(); };
  return badge;
}

function describe({ effect, kind, change, shieldChange }: EffectEvent) {
  if (shieldChange) return `${signed(shieldChange)} SHLD`;
  const label = attributes[effect.attribute].label;
  const amount = `${signed(change)} ${label}`;
  if (kind === 'expire' || kind === 'remove') return change ? `возврат ${amount}` : '';
  if (kind === 'decay' && !change) return '';
  if ((kind === 'apply' || kind === 'extend') && effect.frequency === 'everyUnit') {
    return `стаков ${remaining(effect)}`;
  }
  if (kind === 'extend' || (kind === 'apply' && effect.restore)) {
    return `${signed(magnitude(effect))} ${label} · стаков ${remaining(effect)}`;
  }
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

export function describeTick(event: EffectEvent, showName = true) {
  const text = describe(event);
  const target = event.effect.target === 'opponent' ? 'врагу ' : '';
  return text && `${attributes[event.effect.attribute].icon} ${showName ? event.effect.name + ' · ' : ''}${target}${text}`;
}
