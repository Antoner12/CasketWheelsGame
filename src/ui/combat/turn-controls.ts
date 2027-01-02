import { impactKinds } from '../../combat/impacts';
import { effectIcon, badgeIcon, impactLabels } from './effect-labels';
import type { CombatState } from '../../combat/combat-system';
import type { Modifier, TurnInfo } from '../../combat/turn';
import { createButton } from '../button';

export interface TurnActions {
  spin: () => void;
  reroll: () => void;
  activate: (modifier: Modifier) => void;
  escape: () => void;
}

export const wagerDescription = 'Удваивает параметр M спина. Всё, что не имеет комбостакинга, не подвержено эффекту Вагера';

const modifiers = {
  wager: { name: 'Ставка', icon: '×2', description: wagerDescription },
  frenzy: { name: 'Ярость', icon: '', description: 'Разыграть все группы слева направо с множителями ×1, ×3, ×5' },
};

function createModifier(key: Modifier, actions: Omit<TurnActions, 'escape'>) {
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

export function createTurnControls(actions: Omit<TurnActions, 'escape'>) {
  const tray = document.createElement('div');
  tray.className = 'modifier-tray';
  tray.setAttribute('role', 'group');
  tray.setAttribute('aria-label', 'Активные эффекты игрока');
  const enemyTray = document.createElement('div');
  enemyTray.className = 'modifier-tray modifier-tray--enemy';
  enemyTray.setAttribute('role', 'group');
  enemyTray.setAttribute('aria-label', 'Активные эффекты врага');
  const abilities = document.createElement('div');
  abilities.className = 'combat-abilities';
  const wager = createModifier('wager', actions);
  const frenzy = createModifier('frenzy', actions);
  let displayed: CombatState['activeEffects'] | undefined;
  let shownImpacts: CombatState['impacts'] | undefined;
  abilities.append(wager.button, frenzy.button);

  const spin = createButton({ label: 'Крутить', style: 'primary' });
  spin.classList.add('spin-button');
  return {
    tray, enemyTray, abilities, spin,
    render(turn: TurnInfo, state?: CombatState) {
      const status = state?.status;
      if (state && (displayed !== state.activeEffects || shownImpacts !== state.impacts)) {
        const { activeEffects, impacts } = state;
        shownImpacts = impacts;
        displayed = activeEffects;
        tray.replaceChildren(wager.badge, frenzy.badge);
        enemyTray.replaceChildren();
        for (const role of ['player', 'opponent'] as const) {
          for (const kind of impactKinds) {
            const count = impacts[role][kind];
            const unlimited = kind === 'Unkillable' && impacts[role].debugUnkillable;
            if (!count && !unlimited) continue;
            const { icon, name } = impactLabels[kind];
            let title = name + ' · ' + count;
            if (kind === 'AbiSwap') title = 'Кастер · ∞ · Атака и способность меняются шансами';
            if (kind === 'Unkillable') {
              title = name + (count ? ' · ' + count : '') + '\nПри летальном снижении HP оставляет 1 HP.';
              if (unlimited) title += '\nДебаггер · без расхода стаков';
            }
            const amount = unlimited ? (count ? count + '+∞' : '') : count;
            const badge = badgeIcon(icon, amount, title, kind === 'Cancel');
            (role === 'player' ? tray : enemyTray).append(badge);
          }
        }
        for (const effect of activeEffects) {
          (effect.target === 'player' ? tray : enemyTray).append(effectIcon(effect));
        }
      }
      wager.render(turn);
      frenzy.render(turn);
      const isReroll = turn.phase === 'spinning' || turn.phase === 'awaiting'
        || (turn.phase === 'applying' && status !== 'escape');
      spin.onclick = isReroll ? actions.reroll : actions.spin;
      spin.textContent = turn.phase === 'usingItem' ? 'Предмет' : turn.phase === 'overTime' ? 'Эффекты' : isReroll ? `Реролл · ${turn.reroll.cost} BLD` : 'Крутить';
      spin.disabled = isReroll ? turn.reroll.status !== 'available' : !turn.canStart;
      spin.dataset.status = isReroll ? turn.reroll.status : turn.canStart ? 'available' : 'locked';
      spin.style.setProperty('--window-duration', `${turn.rerollWindowMs}ms`);
      spin.classList.toggle('spin-button--awaiting', turn.phase === 'awaiting');
      if (status === 'escape') spin.textContent = 'Вы сбежали';
    },
  };
}
