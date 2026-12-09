import type { CombatState, SpinResult } from '../../combat/combat-system';
import type { CombatEntity, CombatRole } from '../../combat/entity';
import { createButton } from '../button';
import { playAnimation, reducedMotion } from './animation';
import { createReels, symbolFaces } from './reels';
import './style.css';

export interface DebugActions {
  exit: () => void;
  restart: () => void;
  restore: (role: CombatRole) => void;
  playerHealLabel: string;
}

function createFighter(entity: CombatEntity, portrait: string) {
  const element = document.createElement('article');
  element.className = 'fighter';
  element.innerHTML = `
    <h2 class="fighter__name"></h2>
    <div class="fighter__portrait">
      <img class="fighter__sprite" alt="" />
      <span class="fighter__stun" hidden></span>
    </div>
    <p class="fighter__hp"></p>
    <progress class="fighter__meter"></progress>`;

  const name = element.querySelector('h2')!;
  const stage = element.querySelector<HTMLElement>('.fighter__portrait')!;
  const sprite = element.querySelector('img')!;
  const stun = element.querySelector<HTMLElement>('.fighter__stun')!;
  const hp = element.querySelector<HTMLElement>('.fighter__hp')!;
  const meter = element.querySelector('progress')!;
  name.textContent = entity.name;
  sprite.src = portrait;
  meter.setAttribute('aria-label', `Здоровье: ${entity.name}`);

  return {
    element,
    sprite,
    stage,
    id: entity.id,
    render(state: CombatEntity, stunSpins = 0) {
      hp.textContent = `${state.currentHp} / ${state.maxHp} HP`;
      meter.max = state.maxHp;
      meter.value = state.currentHp;
      stun.hidden = stunSpins === 0 || state.currentHp === 0;
      stun.textContent = `Оглушение · ${stunSpins}`;
      element.classList.toggle('fighter--down', state.currentHp === 0);
    },
  };
}

function createDebugPane(actions: DebugActions) {
  const element = document.createElement('fieldset');
  element.className = 'combat-debug';
  const title = document.createElement('legend');
  title.textContent = 'Дебаг';

  const healPlayer = createButton({ label: actions.playerHealLabel, onPress: () => actions.restore('player') });
  const healOpponent = createButton({ label: 'Вылечить врага', onPress: () => actions.restore('opponent') });
  const buttons = document.createElement('div');
  buttons.className = 'combat-debug__actions';
  buttons.append(
    createButton({ label: 'Выйти', onPress: actions.exit }),
    createButton({ label: 'Перезапустить бой', onPress: actions.restart }),
    healPlayer,
    healOpponent,
  );
  element.append(title, buttons);
  return { element, healButtons: [healPlayer, healOpponent] };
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
  debugActions?: DebugActions,
) {
  const screen = document.createElement('section');
  screen.className = 'combat-screen';
  screen.setAttribute('aria-labelledby', 'combat-heading');
  screen.innerHTML = `
    <header class="combat-header">
      <h1 id="combat-heading" tabindex="-1">Битва</h1>
      <p class="combat-result" role="status" aria-atomic="true"></p>
    </header>
    <div class="combat-fighters"></div>
    <div class="combat-machine"></div>
    <section class="combat-journal" aria-labelledby="combat-log-heading">
      <h2 id="combat-log-heading">Журнал боя</h2>
      <ol class="combat-log" role="log" aria-live="polite" aria-relevant="additions"></ol>
      <p class="combat-log-empty">Спинов пока нет</p>
    </section>`;

  const title = screen.querySelector('h1')!;
  const outcome = screen.querySelector<HTMLElement>('.combat-result')!;
  const log = screen.querySelector('ol')!;
  const emptyLog = screen.querySelector<HTMLElement>('.combat-log-empty')!;
  const player = createFighter(initial.player, portraits.player);
  const opponent = createFighter(initial.opponent, portraits.opponent);
  const fighters = screen.querySelector<HTMLElement>('.combat-fighters')!;
  fighters.append(player.element, opponent.element);

  const reels = createReels();
  const spinButton = createButton({ label: 'SPIN', style: 'primary', onPress: onSpin });
  spinButton.classList.add('spin-button');
  const machine = screen.querySelector<HTMLElement>('.combat-machine')!;
  machine.append(reels.element, spinButton);
  const debug = debugActions && createDebugPane(debugActions);
  if (debug) screen.append(debug.element);

  host.replaceChildren(screen);
  title.focus();

  return {
    render(state: CombatState) {
      player.render(state.player);
      opponent.render(state.opponent, state.stunSpinsRemaining);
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
      debug?.healButtons.forEach((button) => { button.disabled = busy; });
    },
    clearReels: reels.clear,
    roll: reels.roll,
    markMatches: reels.markMatches,
    async showEffect(result: SpinResult, signal: AbortSignal) {
      const notice = symbolFaces[result.action].notice;
      await Promise.all([
        notice && showNotice(fighters, notice, signal),
        showHpEffect(result, signal),
      ]);
    },
    remove: () => screen.remove(),
  };

  async function showHpEffect(result: SpinResult, signal: AbortSignal) {
    if (result.hpChange === 0) return;
    const target = [player, opponent].find((fighter) => fighter.id === result.targetId);
    if (!target) return;

    const heals = result.hpChange > 0;
    const number = document.createElement('span');
    number.className = `fighter-float fighter-float--${heals ? 'heal' : 'damage'}`;
    number.setAttribute('aria-hidden', 'true');
    number.textContent = `${heals ? '+' : '−'}${Math.abs(result.hpChange)}`;
    target.stage.append(number);

    try {
      if (reducedMotion()) {
        await playAnimation(number, [{ opacity: 1 }, { opacity: 1 }], { duration: 550 }, signal);
        return;
      }

      const animations = [
        playAnimation(number, [
          { transform: 'translate(-50%, 6px)', opacity: 1 },
          { transform: 'translate(-50%, -13px)', opacity: 1, offset: 0.65 },
          { transform: 'translate(-50%, -23px)', opacity: 0 },
        ], { duration: 690, easing: 'ease-out' }, signal),
        playAnimation(target.sprite, heals ? [
          { transform: 'translateY(0)' },
          { transform: 'translateY(-7px)', filter: 'brightness(1.35)' },
          { transform: 'translateY(0)' },
        ] : [
          { transform: 'translateX(0)' },
          { transform: 'translateX(-5px)', filter: 'brightness(1.45)' },
          { transform: 'translateX(5px)' },
          { transform: 'translateX(-3px)' },
          { transform: 'translateX(0)' },
        ], { duration: heals ? 400 : 245 }, signal),
      ];

      if (result.action === 'ATK' || result.action === 'POWER_ATK' || result.action === 'DMG') {
        const attacker = result.action === 'DMG' ? opponent : player;
        const distance = result.action === 'DMG' ? -15 : 15;
        animations.push(playAnimation(attacker.sprite, [
          { transform: 'translateX(0)' },
          { transform: `translateX(${distance}px)`, offset: 0.3 },
          { transform: 'translateX(0)' },
        ], { duration: 290, easing: 'ease-in-out' }, signal));
      }

      await Promise.all(animations);
    } finally {
      number.remove();
    }
  }
}
