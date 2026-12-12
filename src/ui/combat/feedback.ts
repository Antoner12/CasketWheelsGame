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

export async function showReward(player: Fighter, result: SpinEffect, signal: AbortSignal) {
  if (!result.xpGain && !result.bldGain) return;

  const label = result.xpGain ? `+${result.xpGain} XP` : `+${result.bldGain} BLD`;
  const animations = [showFloat(player, label, 'reward', signal)];
  if (!reducedMotion()) {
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
  const number = change === 0 ? '0' : `${heals ? '+' : '−'}${Math.abs(change)}`;
  await Promise.all([
    showFloat(target, number, heals ? 'heal' : 'damage', signal),
    !reducedMotion() && react(target, heals, signal),
  ]);
}

export async function showHpEffect(player: Fighter, opponent: Fighter, result: SpinEffect, signal: AbortSignal) {
  const target = [player, opponent].find((fighter) => fighter.id === result.targetId);
  if (!target) return;

  const attack = result.action === 'ATK' || result.action === 'POWER_ATK' || result.action === 'DMG';
  await Promise.all([
    showHpChange(target, result.hpChange, signal),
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
    !reducedMotion() && lunge(opponent, -15, signal),
    !reducedMotion() && react(player, false, signal),
  ]);
}
