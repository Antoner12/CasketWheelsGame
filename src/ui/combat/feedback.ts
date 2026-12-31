import type { EffectEvent } from '../../combat/over-time';
import { signed } from './effect-labels';
import type { EscapePenalty, SpinEffect } from '../../combat/combat-system';
import { playAnimation, reducedMotion } from './animation';
import type { Fighter } from './fighter';

type FloatStyle = 'heal' | 'damage' | 'reward' | 'blood-loss' | 'hp-loss';

async function showFloat(fighter: Fighter, text: string, style: FloatStyle, signal: AbortSignal) {
  const number = document.createElement('span');
  number.className = `fighter-float fighter-float--${style}`;
  number.setAttribute('aria-hidden', 'true');
  number.textContent = text;
  fighter.stage.append(number);

  try {
    if (reducedMotion()) {
      await playAnimation(number, [{ opacity: 1 }, { opacity: 1 }], { duration: 550 }, signal);
      return;
    }

    await playAnimation(number, [
      { transform: 'translate(-50%, 6px)', opacity: 1 },
      { transform: 'translate(-50%, -13px)', opacity: 1, offset: 0.65 },
      { transform: 'translate(-50%, -23px)', opacity: 0 },
    ], { duration: 690, easing: 'ease-out' }, signal);
  } finally {
    number.remove();
  }
}

export async function showReward(player: Fighter, result: Pick<SpinEffect, 'xpGain' | 'bldGain'>, signal: AbortSignal) {
  if (!result.xpGain && !result.bldGain) return;

  const value = result.xpGain || result.bldGain;
  const label = `${signed(value)} ${result.xpGain ? 'XP' : 'BLD'}`;
  const animations = [showFloat(player, label, value > 0 ? 'reward' : 'blood-loss', signal)];
  if (value > 0 && !reducedMotion()) {
    animations.push(playAnimation(player.avatar, [
      { transform: 'translateY(0)' },
      { transform: 'translateY(-10px)', offset: 0.43 },
      { transform: 'translateY(0)' },
    ], { duration: 380, easing: 'ease-in-out' }, signal));
  }
  await Promise.all(animations);
}

function lunge(attacker: Fighter, distance: number, signal: AbortSignal) {
  return playAnimation(attacker.ground, [
    { transform: 'translateX(0)' },
    { transform: `translateX(${distance}px)`, offset: 0.3 },
    { transform: 'translateX(0)' },
  ], { duration: 290, easing: 'ease-in-out' }, signal);
}

function react(target: Fighter, heals: boolean, signal: AbortSignal) {
  return playAnimation(heals ? target.avatar : target.ground, heals ? [
    { transform: 'translateY(0)' },
    { transform: 'translateY(-7px)', filter: 'brightness(1.35)' },
    { transform: 'translateY(0)' },
  ] : [
    { transform: 'translateX(0)' },
    { transform: 'translateX(-5px)', filter: 'brightness(1.45)' },
    { transform: 'translateX(5px)' },
    { transform: 'translateX(-3px)' },
    { transform: 'translateX(0)' },
  ], { duration: heals ? 400 : 245 }, signal);
}

export async function showHpChange(target: Fighter, change: number, signal: AbortSignal) {
  const heals = change > 0;
  const number = signed(change);
  await Promise.all([
    showFloat(target, number, heals ? 'heal' : 'damage', signal),
    !reducedMotion() && react(target, heals, signal),
  ]);
}

export async function showHpEffect(player: Fighter, opponent: Fighter, result: SpinEffect, signal: AbortSignal) {
  const target = [player, opponent].find((fighter) => fighter.id === result.targetId);
  if (!target) return;

  const attack = !result.reflections && (result.action === 'ATK' || result.action === 'POWER_ATK' || result.action === 'DMG');
  await Promise.all([
    result.shieldChange ? showFloat(target, signed(result.shieldChange) + ' SHLD', 'reward', signal)
      : showHpChange(target, result.hpChange, signal),
    result.shieldChange > 0 && !reducedMotion() && react(target, true, signal),
    attack && !reducedMotion() && (result.action === 'DMG' ? lunge(opponent, -15, signal) : lunge(player, 15, signal)),
  ]);
}

export function lossText(amount: number, resource: 'BLD' | 'HP') {
  return `${amount ? '−' : ''}${amount} ${resource}`;
}

export async function showEscapePenalty(player: Fighter, opponent: Fighter, penalty: EscapePenalty, signal: AbortSignal) {
  await Promise.all([
    showFloat(player, lossText(penalty.hpLoss, 'HP'), 'hp-loss', signal),
    showFloat(player, lossText(penalty.bldLoss, 'BLD'), 'blood-loss', signal),
    !penalty.reflectedHit && !reducedMotion() && lunge(opponent, -15, signal),
    !penalty.reflectedHit && !reducedMotion() && react(player, false, signal),
    penalty.reflectedHit && (penalty.reflectedHit.shieldChange
      ? showFloat(opponent, signed(penalty.reflectedHit.shieldChange) + ' SHLD', 'reward', signal)
      : showHpChange(opponent, penalty.reflectedHit.hpChange, signal)),
  ]);
}

export async function showChanges(
  player: Fighter, opponent: Fighter, events: readonly EffectEvent[], signal: AbortSignal,
) {
  // Two packets can land on one fighter after a reflection. Show them in order.
  await Promise.all([player, opponent].map(async target => {
    const role = target === player ? 'player' : 'opponent';
    for (const event of events) {
      if (signal.aborted) return;
      if (event.recipient !== role) continue;
      const { effect, kind, change, hpChange, shieldChange } = event;
      const hit = effect.attribute === 'currentHp' && effect.value < 0 &&
        (kind === 'tick' || (kind === 'apply' && effect.frequency === 'once'));
      if (shieldChange) {
        await showFloat(target, signed(shieldChange) + ' SHLD', 'reward', signal);
      } else if (hpChange || hit) {
        await showHpChange(target, hpChange, signal);
      } else if (effect.attribute === 'xp' || effect.attribute === 'bld') {
        await showReward(target, {
          xpGain: effect.attribute === 'xp' ? change : 0,
          bldGain: effect.attribute === 'bld' ? change : 0,
        }, signal);
      }
    }
  }));
}

export async function showNotice(
  arena: HTMLElement, message: string, style: 'environment' | 'ability' | 'tick' | 'cycle', signal: AbortSignal,
) {
  const notice = document.createElement('p');
  notice.className = 'combat-notice';
  notice.textContent = message;
  const veil = document.createElement('div');
  veil.className = `combat-veil combat-veil--${style}`;
  arena.append(notice);

  const duration = style === 'environment' ? 2000 : style === 'tick' ? 650 : 1250;
  const frames = reducedMotion()
    ? [{ opacity: 1 }, { opacity: 1 }]
    : [{ opacity: 1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }];
  const animations = [playAnimation(notice, frames, { duration }, signal)];
  if ((style === 'environment' || style === 'ability') && !reducedMotion()) {
    arena.append(veil);
    animations.push(playAnimation(veil, [
      { opacity: 0, transform: 'translateY(12%)' },
      { opacity: 0.7, transform: 'translateY(0)', offset: 0.3 },
      { opacity: 0, transform: 'translateY(-25%)' },
    ], { duration: 950, easing: 'ease-out' }, signal));
    if (style === 'environment') {
      const shake = [0, -3, 3, -2, 2, -1, 0].map((x) => ({ transform: `translateX(${x}px)` }));
      animations.push(playAnimation(arena, shake, { duration: 310 }, signal));
    }
  }
  try {
    await Promise.all(animations);
  } finally {
    notice.remove();
    veil.remove();
  }
}
