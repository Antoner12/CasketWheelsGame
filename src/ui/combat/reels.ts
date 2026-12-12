import type { SlotSymbol, SpinSymbols } from '../../combat/symbols';
import { playAnimation, reducedMotion, wait } from './animation';

interface SymbolFace {
  readonly glyph: string;
  readonly label: string;
  readonly code: string;
  readonly notice?: string;
}

export const symbolFaces: Record<SlotSymbol, SymbolFace> = {
  ATK: { glyph: '⚔️', label: 'Player Attack', code: 'ATK' },
  STUN: { glyph: '⚰️', label: 'Player Secondary Ability (Stun)', code: 'STUN' },
  DMG: { glyph: '💀', label: 'Enemy Attack', code: 'DMG' },
  ENEMY_ABILITY: {
    glyph: '✦💀', label: 'Enemy Secondary Ability', code: 'E-ABI', notice: 'Враг применяет способность',
  },
  ENV: { glyph: '🌐', label: 'Environmental', code: 'ENV', notice: 'Событие локации' },
  XP: { glyph: '🤔', label: 'Обдумать тактику', code: 'XP' },
  BLD: { glyph: '🩸', label: 'Собрать кровь', code: 'BLD' },
  POWER_ATK: { glyph: '⚔️', label: 'Усиленная атака', code: 'ATK+' },
};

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
    code.textContent = symbolFaces[symbol].code;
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
      ? `Барабан ${index + 1}: ${symbolFaces[symbol].label}`
      : `Барабан ${index + 1}: пусто`);
  }

  show();

  return {
    element,
    clear() {
      element.classList.remove('reel--matched', 'reel--active');
      show();
    },

    async roll(symbol: SlotSymbol, cycle: readonly SlotSymbol[], signal: AbortSignal) {
      element.classList.remove('reel--matched', 'reel--active');
      element.setAttribute('aria-label', `Барабан ${index + 1}: вращение`);

      const duration = 720 + index * 520;
      if (reducedMotion()) {
        element.replaceChildren(createFace());
        await wait(duration, signal);
      } else {
        const tape = document.createElement('span');
        tape.className = 'reel__tape';
        const sequence = [...cycle, ...cycle, ...cycle.slice(0, index * 2), symbol];
        tape.append(...sequence.map(createFace));
        element.replaceChildren(tape);

        await playAnimation(tape, [
          { transform: 'translateY(0)' },
          { transform: `translateY(-${100 * (sequence.length - 1) / sequence.length}%)` },
        ], { duration, easing: 'cubic-bezier(.25,.35,.3,1)', fill: 'forwards' }, signal);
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
    highlight(start: number, count: number) {
      reels.forEach(({ element }, index) => {
        element.classList.toggle('reel--matched', index < start + count);
        element.classList.toggle('reel--active', index >= start && index < start + count);
      });
    },
    async roll(symbols: SpinSymbols, cycle: readonly SlotSymbol[], signal: AbortSignal, onSecond: () => void) {
      await Promise.all(reels.map(async (reel, index) => {
        await reel.roll(symbols[index], cycle, signal);
        if (index === 1 && !signal.aborted) onSecond();
      }));
    },
  };
}
