import type { CombatState, EscapePenalty, SpinEffect, SpinResult } from '../../combat/combat-system';
import type { CombatRole } from '../../combat/entity';
import type { TurnInfo } from '../../combat/turn';
import { createTurnControls } from './turn-controls';
import type { TurnActions } from './turn-controls';
import { playAnimation, reducedMotion } from './animation';
import { showEscapePenalty, showHpChange, showHpEffect, showReward } from './feedback';
import { createCasket, createFighter } from './fighter';
import { playStunCharge, recoverFromStun } from './stun';
import { createReels, symbolFaces } from './reels';
import './style.css';

export type CombatSprites = Record<CombatRole | 'casket', string>;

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

function logText({ action, multiplier, xpGain, bldGain }: SpinEffect, compact: boolean): string {
  const face = symbolFaces[action];
  if (compact) {
    const gain = xpGain || bldGain;
    return `${face.code} ×${multiplier}${gain ? ` (+${gain})` : ''}`;
  }
  if (face.notice) return `${face.notice} ×${multiplier}.`;
  if (xpGain) return `Обдумать тактику ×${multiplier} · +${xpGain} XP.`;
  if (bldGain) return `Собрать кровь ×${multiplier} · +${bldGain} BLD.`;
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
  sprites: CombatSprites,
  actions: TurnActions,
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
        <div><dt>BLD</dt><dd data-resource="bld"></dd></div>
      </dl>
    </footer>`;

  const title = screen.querySelector('h1')!;
  const outcome = screen.querySelector<HTMLElement>('.combat-result')!;
  const log = screen.querySelector('ol')!;
  const emptyLog = screen.querySelector<HTMLElement>('.combat-log-empty')!;
  const player = createFighter(initial.player, sprites.player, 'player');
  const opponent = createFighter(initial.opponent, sprites.opponent, 'opponent');
  const arena = screen.querySelector<HTMLElement>('.combat-arena')!;
  const controls = createTurnControls(actions);
  screen.querySelector('.combat-health')!.append(player.hp, controls.tray, opponent.hp);
  if (landscape) {
    const background = document.createElement('img');
    background.className = 'combat-arena__landscape';
    background.alt = '';
    background.src = landscape;
    arena.append(background);
  }
  const casket = createCasket(sprites.casket);
  arena.append(casket.stage, player.stage, opponent.stage);

  title.textContent = `Битва с ${initial.opponent.instrumentalName}`;
  screen.querySelector('.combat-player__name')!.textContent = initial.player.name;
  const xp = screen.querySelector('[data-resource="xp"]')!;
  const bld = screen.querySelector('[data-resource="bld"]')!;

  const reels = createReels();
  const machine = screen.querySelector<HTMLElement>('.combat-machine')!;
  machine.append(reels.element, controls.abilities, controls.spin);
  screen.append(controls.escape);
  host.replaceChildren(screen);
  const titleObserver = observeTitle(title);
  let recovery: AbortController | undefined;
  title.focus();

  function renderStats(state: CombatState) {
    player.render(state.player);
    opponent.render(state.opponent);
    xp.textContent = String(state.player.xp);
    bld.textContent = String(state.player.bld);
  }

  function appendLog(result: SpinResult, historyLength: number) {
    const entry = document.createElement('li');
    const parts = result.effects.map((effect, index) => {
      const part = document.createElement('span');
      part.textContent = logText(effect, result.effects.length > 1);
      part.title = logText(effect, false);
      if (index) entry.append(' · ');
      entry.append(part);
      return part;
    });
    if (log.children.length === historyLength) log.firstElementChild?.remove();
    log.append(entry);
    emptyLog.hidden = true;
    return parts;
  }

  async function showEffect(effect: SpinEffect, signal: AbortSignal) {
    if (effect.action === 'STUN') {
      await playStunCharge(arena, casket, opponent, effect.state.stunSpinsRemaining, signal);
      return;
    }
    const notice = symbolFaces[effect.action].notice;
    await Promise.all([
      notice && showNotice(arena, notice, signal),
      showHpEffect(player, opponent, effect, signal),
      showReward(player, effect, signal),
    ]);
  }

  return {
    render(state: CombatState, turn: TurnInfo, penalty: EscapePenalty) {
      recovery?.abort();
      controls.render(turn, state.status, penalty);
      renderStats(state);
      if (turn.phase === 'applying') return;
      opponent.setStun(stunTurns(state));
      outcome.textContent = state.status === 'victory' ? 'Победа'
        : state.status === 'defeat' ? 'Поражение' : state.status === 'escape' ? 'Побег' : '';
    },
    showRecovery(role: CombatRole, restored: number) {
      recovery = new AbortController();
      void showHpChange(role === 'player' ? player : opponent, restored, recovery.signal);
    },
    reset() {
      reels.clear();
      log.replaceChildren();
      emptyLog.hidden = false;
    },
    focusBattle() {
      // The debugger is below the game on small screens. Bring Reroll into reach.
      if (window.matchMedia('(max-width: 899px)').matches) {
        const spinBottom = machine.getBoundingClientRect().bottom - screen.getBoundingClientRect().top;
        if (spinBottom <= window.innerHeight) screen.scrollIntoView({ block: 'start' });
        else machine.scrollIntoView({ block: 'center' });
      }
    },
    roll: reels.roll,
    async showEffects(
      history: readonly SpinResult[],
      state: CombatState,
      signal: AbortSignal,
      onEffect: (snapshot: CombatState) => void,
    ) {
      const result = history[history.length - 1];
      const entries = appendLog(result, history.length);
      let start = 0;
      for (const [index, effect] of result.effects.entries()) {
        onEffect(effect.state);
        reels.highlight(start, effect.reelCount);
        entries[index].classList.add('combat-log__active');
        await showEffect(effect, signal);
        if (signal.aborted) return;
        entries[index].classList.remove('combat-log__active');
        start += effect.reelCount;
      }
      reels.highlight(start, 0);
      if (stunTurns(state) > 0) opponent.setStun(state.stunSpinsRemaining);
      else await recoverFromStun(opponent, signal);
    },
    async showEscape(penalty: EscapePenalty, signal: AbortSignal) {
      await recoverFromStun(opponent, signal);
      if (signal.aborted) return;
      await showEscapePenalty(player, opponent, penalty, signal);
    },
    remove() {
      recovery?.abort();
      titleObserver.disconnect();
      screen.remove();
    },
  };
}
