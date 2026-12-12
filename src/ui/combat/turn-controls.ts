import type { CombatStatus, EscapePenalty } from '../../combat/combat-system';
import type { Modifier, TurnInfo } from '../../combat/turn';
import { createButton } from '../button';
import { lossText } from './feedback';

export interface TurnActions {
  spin: () => void;
  reroll: () => void;
  activate: (modifier: Modifier) => void;
  escape: () => void;
}

const modifiers = {
  wager: { name: 'Wager', icon: '×2', description: 'Удвоить множители всех эффектов, включая атаки врага' },
  frenzy: { name: 'Frenzy', icon: '', description: 'Разыграть все группы слева направо с множителями ×1, ×3, ×5' },
};

function createModifier(key: Modifier, actions: TurnActions) {
  const { name, icon, description } = modifiers[key];
  const button = createButton({ label: '', onPress: () => actions.activate(key) });
  button.classList.add('modifier-button');
  const badge = document.createElement('span');
  badge.className = `modifier-icon modifier-icon--${key}`;
  badge.textContent = icon;
  badge.setAttribute('role', 'img');
  badge.setAttribute('aria-label', name);
  badge.title = `${name} · ${description}`;
  const buttonIcon = badge.cloneNode(true) as HTMLElement;
  buttonIcon.setAttribute('aria-hidden', 'true');
  const cost = document.createElement('small');
  button.append(buttonIcon, name, cost);

  return {
    button,
    badge,
    render(turn: TurnInfo) {
      const ability = turn[key];
      const active = ability.status === 'active';
      button.dataset.status = ability.status;
      button.setAttribute('aria-pressed', String(active));
      button.disabled = ability.status !== 'available';
      button.title = ability.status === 'unaffordable' ? `Недостаточно BLD. ${description}` : description;
      cost.textContent = active ? 'Активно' : `${ability.cost} BLD`;
      badge.hidden = !active;
    },
  };
}

export function createTurnControls(actions: TurnActions) {
  const tray = document.createElement('div');
  tray.className = 'modifier-tray';
  tray.setAttribute('role', 'group');
  tray.setAttribute('aria-label', 'Активные эффекты игрока');
  const abilities = document.createElement('div');
  abilities.className = 'combat-abilities';
  const wager = createModifier('wager', actions);
  const frenzy = createModifier('frenzy', actions);
  tray.append(wager.badge, frenzy.badge);
  abilities.append(wager.button, frenzy.button);

  const spin = createButton({ label: 'SPIN', style: 'primary' });
  spin.classList.add('spin-button');
  const escape = createButton({ label: '', onPress: actions.escape });
  const escapeLabel = document.createTextNode('Сбежать');
  escape.classList.add('escape-button');
  const penalty = document.createElement('span');
  escape.append(escapeLabel, penalty);

  return {
    tray, abilities, spin, escape,
    render(turn: TurnInfo, status: CombatStatus, losses: EscapePenalty) {
      wager.render(turn);
      frenzy.render(turn);
      const isReroll = turn.phase === 'spinning' || turn.phase === 'awaiting'
        || (turn.phase === 'applying' && status !== 'escape');
      spin.onclick = isReroll ? actions.reroll : actions.spin;
      spin.textContent = isReroll ? `REROLL · ${turn.reroll.cost} BLD` : 'SPIN';
      spin.disabled = isReroll ? turn.reroll.status !== 'available' : !turn.canStart;
      spin.dataset.status = isReroll ? turn.reroll.status : turn.canStart ? 'available' : 'locked';
      spin.style.setProperty('--window-duration', `${turn.rerollWindowMs}ms`);
      spin.classList.toggle('spin-button--awaiting', turn.phase === 'awaiting');
      escape.disabled = !turn.canStart;
      if (turn.canStart) {
        penalty.textContent = `${lossText(losses.hpLoss, 'HP')} · ${lossText(losses.bldLoss, 'BLD')}`;
      }
      escape.hidden = status === 'victory' || status === 'defeat';
      escape.classList.toggle('escape-button--escaped', status === 'escape');
      escapeLabel.textContent = status === 'escape' ? 'Потери при побеге' : 'Сбежать';
    },
  };
}
