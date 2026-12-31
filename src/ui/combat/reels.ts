import type { CombatAbility } from '../../combat/combat-system';
import { forcedSlots, type SlotSymbol, type SpinSymbols } from '../../combat/symbols';
import { playAnimation, reducedMotion, wait } from './animation';

interface SymbolFace {
  readonly glyph: string;
  readonly label: string;
  readonly code: string;
}

export const symbolFaces: Record<SlotSymbol, SymbolFace> = {
  ...forcedSlots,
  ATK: { glyph: '⚔️', label: 'Атака игрока', code: 'ATK' },
  CASKET: { glyph: '⚰️', label: 'Применить гроб', code: 'CASKET' },
  ABI: { glyph: '', label: 'Применить способность', code: 'ABI' },
  DMG: { glyph: '💀', label: 'Атака врага', code: 'DMG' },
  ENEMY_ABILITY: {
    glyph: '✦💀', label: 'Способность врага', code: 'E-ABI',
  },
  ENV: { glyph: '🌐', label: 'Локация', code: 'ENV' },
  XP: { glyph: '🤔', label: 'Обдумать тактику', code: 'XP' },
  BLD: { glyph: '🩸', label: 'Собрать кровь', code: 'BLD' },
  StunHeal: { glyph: '💉', label: 'Подлечиться', code: 'StunHeal' },
  POWER_ATK: { glyph: '⚔️', label: 'Усиленная атака', code: 'ATK+' },
};

export type SymbolFaces = typeof symbolFaces;

export function encounterFaces(casket?: CombatAbility, enemy?: CombatAbility, location?: CombatAbility, character?: CombatAbility): SymbolFaces {
  const withIcon = (face: SymbolFace, source?: CombatAbility) => source ? { ...face, glyph: source.icon } : face;
  return {
    ...symbolFaces,
    CASKET: withIcon(symbolFaces.CASKET, casket),
    ABI: withIcon(symbolFaces.ABI, character),
    ENEMY_ABILITY: withIcon(symbolFaces.ENEMY_ABILITY, enemy),
    ENV: withIcon(symbolFaces.ENV, location),
  };
}

// Escape is visual only and never belongs to the combat symbol pool.
type DisplaySymbol = SlotSymbol | 'escape';
type DisplayFaces = Record<DisplaySymbol, SymbolFace>;

function createFace(faces: DisplayFaces, symbol?: DisplaySymbol): HTMLSpanElement {
  const face = document.createElement('span');
  face.className = 'reel-face';

  const glyph = document.createElement('span');
  glyph.className = 'reel-face__glyph';
  glyph.textContent = symbol ? faces[symbol].glyph : '—';
  face.append(glyph);

  if (symbol && faces[symbol].code) {
    const code = document.createElement('span');
    code.className = 'reel-face__code';
    code.textContent = faces[symbol].code;
    face.append(code);
  }

  return face;
}

function createReel(index: number, faces: DisplayFaces) {
  const element = document.createElement('li');
  element.className = 'reel';

  function show(symbol?: DisplaySymbol) {
    element.replaceChildren(createFace(faces, symbol));
    element.setAttribute('aria-label', symbol
      ? `Барабан ${index + 1}: ${faces[symbol].label}`
      : `Барабан ${index + 1}: пусто`);
  }

  show();

  return {
    element,
    clear() {
      element.classList.remove('reel--matched', 'reel--active');
      show();
    },

    async roll(symbol: DisplaySymbol, cycle: readonly SlotSymbol[], signal: AbortSignal) {
      element.classList.remove('reel--matched', 'reel--active');
      element.setAttribute('aria-label', `Барабан ${index + 1}: вращение`);

      const duration = 720 + index * 520;
      if (reducedMotion()) {
        element.replaceChildren(createFace(faces));
        await wait(duration, signal);
      } else {
        const tape = document.createElement('span');
        tape.className = 'reel__tape';
        const sequence = [...cycle, ...cycle, ...cycle.slice(0, index * 2), symbol];
        tape.append(...sequence.map((item) => createFace(faces, item)));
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

export function createReels(faces: SymbolFaces) {
  const element = document.createElement('ol');
  element.className = 'combat-reels';
  element.setAttribute('aria-label', 'Барабаны');

  const display = { ...faces, escape: { glyph: '🏃', label: 'Побег', code: '' } };
  const reels = [0, 1, 2].map((i) => createReel(i, display));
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
    async escape(cycle: readonly SlotSymbol[], signal: AbortSignal) {
      await Promise.all(reels.map(reel => reel.roll('escape', cycle, signal)));
    },
    async roll(symbols: SpinSymbols, cycle: readonly SlotSymbol[], signal: AbortSignal, onSecond: () => void) {
      await Promise.all(reels.map(async (reel, index) => {
        await reel.roll(symbols[index], cycle, signal);
        if (index === 1 && !signal.aborted) onSecond();
      }));
    },
  };
}
