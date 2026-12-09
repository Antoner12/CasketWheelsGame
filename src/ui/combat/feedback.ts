import type { SpinResult } from '../../combat/combat-system';
import { playAnimation, reducedMotion } from './animation';
import type { Fighter } from './fighter';

async function showFloat(fighter: Fighter, text: string, style: 'heal' | 'damage' | 'reward', signal: AbortSignal) {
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

export async function showReward(player: Fighter, result: SpinResult, signal: AbortSignal) {
  if (!result.xpGain && !result.rubGain) return;

  const label = result.xpGain ? `+${result.xpGain} XP` : `+${result.rubGain} RUB`;
  const animations = [showFloat(player, label, 'reward', signal)];
  if (!reducedMotion()) {
    animations.push(playAnimation(player.sprite, [
      { transform: 'translateY(0)' },
      { transform: 'translateY(-10px)', offset: 0.43 },
      { transform: 'translateY(0)' },
    ], { duration: 380, easing: 'ease-in-out' }, signal));
  }
  await Promise.all(animations);
}

export async function showHpEffect(player: Fighter, opponent: Fighter, result: SpinResult, signal: AbortSignal) {
  if (result.hpChange === 0) return;
  const target = [player, opponent].find((fighter) => fighter.id === result.targetId);
  if (!target) return;

  const heals = result.hpChange > 0;
  const number = `${heals ? '+' : '−'}${Math.abs(result.hpChange)}`;
  const animations = [showFloat(target, number, heals ? 'heal' : 'damage', signal)];
  if (!reducedMotion()) {
    animations.push(playAnimation(target.sprite, heals ? [
      { transform: 'translateY(0)' },
      { transform: 'translateY(-7px)', filter: 'brightness(1.35)' },
      { transform: 'translateY(0)' },
    ] : [
      { transform: 'translateX(0)' },
      { transform: 'translateX(-5px)', filter: 'brightness(1.45)' },
      { transform: 'translateX(5px)' },
      { transform: 'translateX(-3px)' },
      { transform: 'translateX(0)' },
    ], { duration: heals ? 400 : 245 }, signal));

    if (result.action === 'ATK' || result.action === 'POWER_ATK' || result.action === 'DMG') {
      const attacker = result.action === 'DMG' ? opponent : player;
      const distance = result.action === 'DMG' ? -15 : 15;
      animations.push(playAnimation(attacker.sprite, [
        { transform: 'translateX(0)' },
        { transform: `translateX(${distance}px)`, offset: 0.3 },
        { transform: 'translateX(0)' },
      ], { duration: 290, easing: 'ease-in-out' }, signal));
    }
  }

  await Promise.all(animations);
}
