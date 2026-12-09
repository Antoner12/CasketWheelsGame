import type { CombatState, SpinResult } from '../../combat/combat-system';
import type { CombatRole } from '../../combat/entity';
import { createButton } from '../button';
import { playAnimation, reducedMotion } from './animation';
import { showHpEffect, showReward } from './feedback';
import { createFighter } from './fighter';
import { playStunCharge, recoverFromStun } from './stun';
import { createReels, symbolFaces } from './reels';
import './style.css';

function stunTurns(state: CombatState): number {
  return state.status === 'ongoing' ? state.stunSpinsRemaining : 0;
}

function observeTitle(title: HTMLHeadingElement) {
  function fit() {
    title.style.removeProperty('font-size');
    const available = title.clientWidth;
    const required = title.scrollWidth;
    if (available > 0 && required > available) {
      const size = parseFloat(getComputedStyle(title).fontSize);
      title.style.fontSize = `${Math.floor(size * available / required * 10) / 10}px`;
    }
  }

  const observer = new ResizeObserver(fit);
  observer.observe(title);
  void document.fonts.ready.then(() => {
    if (title.isConnected) fit();
  });
  fit();
  return observer;
}

function logText({ action, multiplier, xpGain, rubGain }: SpinResult): string {
  const face = symbolFaces[action];
  if (face.notice) return `${face.notice} ×${multiplier}.`;
  if (xpGain) return `Обдумать тактику ×${multiplier} · +${xpGain} XP.`;
  if (rubGain) return `Схватить деньгу ×${multiplier} · +${rubGain} RUB.`;
  return `Выпал ${face.code} ×${multiplier}.`;
}

async function showNotice(host: HTMLElement, message: string, signal: AbortSignal) {
  const notice = document.createElement('p');
  notice.className = 'combat-notice';
  notice.textContent = message;
  host.append(notice);

  const frames = reducedMotion()
    ? [{ opacity: 1 }, { opacity: 1 }]
    : [{ opacity: 1 }, { opacity: 1, offset: 0.9 }, { opacity: 0 }];
  try {
    await playAnimation(notice, frames, { duration: 2000 }, signal);
  } finally {
    notice.remove();
  }
}

export function mountCombatView(
  host: HTMLElement,
  initial: CombatState,
  portraits: Record<CombatRole, string>,
  onSpin: () => void,
  landscape?: string,
) {
  const screen = document.createElement('section');
  screen.className = 'combat-screen';
  screen.setAttribute('aria-labelledby', 'combat-heading');
  screen.innerHTML = `
    <header class="combat-header">
      <h1 id="combat-heading" tabindex="-1"></h1>
      <p class="combat-result" role="status" aria-atomic="true"></p>
    </header>
    <div class="combat-stage">
      <div class="combat-health"></div>
      <div class="combat-arena"></div>
    </div>
    <div class="combat-machine"></div>
    <section class="combat-journal" aria-labelledby="combat-log-heading">
      <h2 id="combat-log-heading">Журнал боя</h2>
      <ol class="combat-log" role="log" aria-live="polite" aria-relevant="additions"></ol>
      <p class="combat-log-empty">Спинов пока нет</p>
    </section>
    <footer class="combat-player">
      <strong class="combat-player__name"></strong>
      <dl class="combat-player__resources">
        <div><dt>XP</dt><dd data-resource="xp"></dd></div>
        <div><dt>RUB</dt><dd data-resource="rub"></dd></div>
      </dl>
    </footer>`;

  const title = screen.querySelector('h1')!;
  const outcome = screen.querySelector<HTMLElement>('.combat-result')!;
  const log = screen.querySelector('ol')!;
  const emptyLog = screen.querySelector<HTMLElement>('.combat-log-empty')!;
  const player = createFighter(initial.player, portraits.player, 'player');
  const opponent = createFighter(initial.opponent, portraits.opponent, 'opponent');
  const arena = screen.querySelector<HTMLElement>('.combat-arena')!;
  screen.querySelector('.combat-health')!.append(player.hp, opponent.hp);
  if (landscape) {
    const background = document.createElement('img');
    background.className = 'combat-arena__landscape';
    background.alt = '';
    background.src = landscape;
    arena.append(background);
  }
  arena.append(player.stage, opponent.stage);

  title.textContent = `Битва с ${initial.opponent.instrumentalName}`;
  screen.querySelector('.combat-player__name')!.textContent = initial.player.name;
  const xp = screen.querySelector('[data-resource="xp"]')!;
  const rub = screen.querySelector('[data-resource="rub"]')!;

  const reels = createReels();
  const spinButton = createButton({ label: 'SPIN', style: 'primary', onPress: onSpin });
  spinButton.classList.add('spin-button');
  const machine = screen.querySelector<HTMLElement>('.combat-machine')!;
  machine.append(reels.element, spinButton);
  host.replaceChildren(screen);
  const titleObserver = observeTitle(title);
  title.focus();

  return {
    render(state: CombatState, busy: boolean) {
      player.render(state.player);
      opponent.render(state.opponent);
      if (!busy) opponent.setStun(stunTurns(state));
      xp.textContent = String(state.player.xp);
      rub.textContent = String(state.player.rub);
      outcome.textContent = state.status === 'victory' ? 'Победа'
        : state.status === 'defeat' ? 'Поражение' : '';
    },
    updateLog(history: readonly SpinResult[]) {
      // Preserve existing entries so the live log announces only the new spin.
      if (history.length === 0) {
        log.replaceChildren();
      } else {
        const entry = document.createElement('li');
        entry.textContent = logText(history[history.length - 1]);
        if (log.children.length === history.length) log.firstElementChild?.remove();
        log.append(entry);
      }
      emptyLog.hidden = history.length > 0;
    },
    setBusy(busy: boolean, state: CombatState) {
      machine.classList.toggle('combat-machine--busy', busy);
      spinButton.disabled = busy || state.status !== 'ongoing';
    },
    clearReels: reels.clear,
    roll: reels.roll,
    markMatches: reels.markMatches,
    async showEffect(result: SpinResult, state: CombatState, signal: AbortSignal) {
      const turns = stunTurns(state);
      if (result.action === 'STUN') {
        await playStunCharge(arena, player, opponent, turns, signal);
        return;
      }

      const notice = symbolFaces[result.action].notice;
      await Promise.all([
        notice && showNotice(arena, notice, signal),
        showHpEffect(player, opponent, result, signal),
        showReward(player, result, signal),
      ]);
      if (signal.aborted) return;

      if (turns > 0) opponent.setStun(turns);
      else await recoverFromStun(opponent, signal);
    },
    remove() {
      titleObserver.disconnect();
      screen.remove();
    },
  };
}
