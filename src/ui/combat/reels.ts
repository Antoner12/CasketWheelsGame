import type { SpinSymbols, SlotSymbol } from '../../combat/symbols';
import { playAnimation, reducedMotion } from './animation';

export const symbolFaces = {
  ATK: { glyph: '⚔️', label: 'Атака' },
  DMG: { glyph: '💀', label: 'Урон' },
  HEAL: { glyph: '✚', label: 'Лечение' },
  MISS: { glyph: '🗑️', label: 'Промах' },
} satisfies Record<SlotSymbol, { glyph: string; label: string }>;

function createFace(symbol?: SlotSymbol): HTMLSpanElement {
  const face = document.createElement('span');
  face.className = 'reel-face';

  const glyph = document.createElement('span');
  glyph.className = 'reel-face__glyph';
  glyph.textContent = symbol ? symbolFaces[symbol].glyph : '—';
  face.append(glyph);

  if (symbol) {
    const code = document.createElement('span');
    code.className = 'reel-face__code';
    code.textContent = symbol;
    face.append(code);
  }

  return face;
}

function createReel(index: number) {
  const element = document.createElement('li');
  element.className = 'reel';

  function show(symbol?: SlotSymbol) {
    element.replaceChildren(createFace(symbol));
    element.setAttribute('aria-label', symbol
      ? `Барабан ${index + 1}: ${symbol}, ${symbolFaces[symbol].label}`
      : `Барабан ${index + 1}: пусто`);
  }

  show();

  return {
    element,
    clear() {
      element.classList.remove('reel--matched');
      show();
    },
    markMatched(matched: boolean) {
      element.classList.toggle('reel--matched', matched);
    },
    async roll(symbol: SlotSymbol, signal: AbortSignal) {
      element.classList.remove('reel--matched');

      if (!reducedMotion()) {
        const tape = document.createElement('span');
        tape.className = 'reel__tape';
        const cycle = Object.keys(symbolFaces) as SlotSymbol[];
        const sequence = [...cycle.slice(index), ...cycle, symbol];
        tape.append(...sequence.map(createFace));
        element.replaceChildren(tape);

        await playAnimation(tape, [
          { transform: 'translateY(0)' },
          { transform: `translateY(-${100 * (sequence.length - 1) / sequence.length}%)` },
        ], { duration: 370 + index * 110, easing: 'cubic-bezier(.15,.55,.3,1)', fill: 'forwards' }, signal);
      }

      if (!signal.aborted) show(symbol);
    },
  };
}

export function createReels() {
  const element = document.createElement('ol');
  element.className = 'combat-reels';
  element.setAttribute('aria-label', 'Барабаны');

  const reels = [createReel(0), createReel(1), createReel(2)];
  element.append(...reels.map((reel) => reel.element));

  return {
    element,
    clear: () => reels.forEach((reel) => reel.clear()),
    markMatches: (multiplier: number) => reels.forEach((reel, index) => reel.markMatched(index < multiplier)),
    roll: (symbols: SpinSymbols, signal: AbortSignal) =>
      Promise.all(reels.map((reel, index) => reel.roll(symbols[index], signal))),
  };
}
