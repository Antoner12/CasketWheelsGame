import { playAnimation, reducedMotion } from './animation';
import type { Casket, Fighter } from './fighter';

interface SpriteBounds {
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
}

const opaqueBounds = new WeakMap<HTMLImageElement, SpriteBounds>();

function readOpaqueBounds(image: HTMLImageElement): SpriteBounds {
  const { naturalWidth: width, naturalHeight: height } = image;
  const full = { left: 0, right: width, bottom: height };
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return full;

  try {
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, width, height);
    let left = width;
    let right = 0;
    let bottom = 0;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (data[(y * width + x) * 4 + 3] === 0) continue;
        left = Math.min(left, x);
        right = Math.max(right, x + 1);
        bottom = y + 1;
      }
    }
    return left < right ? { left, right, bottom } : full;
  } catch {
    // Use the image box when its pixels are unavailable, for example on a remote portrait.
    return full;
  }
}

function visibleBounds(image: HTMLImageElement): SpriteBounds {
  const { left, right, bottom, width, height } = image.getBoundingClientRect();
  if (!image.naturalWidth || !image.naturalHeight) return { left, right, bottom };

  let pixels = opaqueBounds.get(image);
  if (!pixels) {
    pixels = readOpaqueBounds(image);
    opaqueBounds.set(image, pixels);
  }

  // The sprite is centered and sized with object-fit: contain.
  const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
  const imageLeft = left + (width - image.naturalWidth * scale) / 2;
  const imageTop = bottom - (height + image.naturalHeight * scale) / 2;
  return {
    left: imageLeft + pixels.left * scale,
    right: imageLeft + pixels.right * scale,
    bottom: imageTop + pixels.bottom * scale,
  };
}

export async function playStunCharge(
  arena: HTMLElement,
  casket: Casket,
  opponent: Fighter,
  turns: number,
  signal: AbortSignal,
) {
  if (signal.aborted) return;
  if (reducedMotion()) {
    opponent.setStun(turns);
    return;
  }
  await Promise.allSettled([casket.sprite.decode(), opponent.sprite.decode()]);
  if (signal.aborted) return;

  const field = arena.getBoundingClientRect();
  const attacker = visibleBounds(casket.sprite);
  const target = visibleBounds(opponent.sprite);
  // Move from the rear lane to the opponent's feet, accounting for transparent padding.
  const dx = Math.max(0, Math.round(target.left - attacker.right + 2));
  const dy = Math.round(target.bottom - attacker.bottom);
  const contact = `translate(${dx}px, ${dy}px)`;
  const retreat = Math.min(8, Math.max(0, Math.floor(attacker.left - field.left - 1)));
  const openSpace = Math.max(0, Math.floor(field.right - target.right - 4));
  // A second Stun in the same Frenzy starts from the first impact's position.
  const origin = opponent.stage.style.transform || 'translateX(0)';
  const resting = opponent.stage.style.transform || `translateX(${Math.min(11, openSpace)}px)`;
  const overshoot = Math.min(15, openSpace);
  const duration = 590;
  const impact = 0.6;
  const impactHoldEnd = 0.65;

  opponent.stage.style.setProperty('--stun-impact-delay', `${duration * impact}ms`);
  opponent.stage.style.transform = resting;
  opponent.setStun(turns);

  await Promise.all([
    playAnimation(casket.stage, [
      { transform: 'translateX(0)', offset: 0, easing: 'ease-out' },
      { transform: `translateX(-${retreat}px)`, offset: 0.2, easing: 'ease-in' },
      { transform: contact, offset: impact },
      { transform: contact, offset: impactHoldEnd, easing: 'ease-out' },
      { transform: 'translateX(0)', offset: 1 },
    ], { duration }, signal),
    playAnimation(opponent.stage, [
      { transform: origin, offset: 0 },
      { transform: origin, offset: impact },
      { transform: origin, offset: impactHoldEnd, easing: 'ease-out' },
      { transform: `${origin} translateX(${overshoot}px)`, offset: 0.78, easing: 'ease-in-out' },
      { transform: resting, offset: 1 },
    ], { duration }, signal),
  ]);
}

export async function recoverFromStun(opponent: Fighter, signal: AbortSignal) {
  const displaced = opponent.stage.style.transform;
  opponent.setStun(0);
  if (!displaced || reducedMotion()) return;

  await playAnimation(opponent.stage, [
    { transform: displaced },
    { transform: 'translateX(0)' },
  ], { duration: 200, easing: 'ease-out' }, signal);
}
