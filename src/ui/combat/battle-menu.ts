import { statsFromStrength } from '../../combat/entity';
import type { CombatState, EscapePenalty } from '../../combat/combat-system';
import type { CombatRole } from '../../combat/entity';
import type { TurnInfo } from '../../combat/turn';
import type { Card } from '../../content/library';
import { createButton } from '../button';
import { signed } from './effect-labels';
import { lossText } from './feedback';
import type { CombatSprites } from './fighter';
import { createBattleSettings, type BattleSettingsActions } from './battle-settings';
import './battle-menu.css';

export type CasketInfo = Pick<Card<'caskets'>, 'Name' | 'STR' | 'DEF' | 'LCK'>;
export interface BattleInfo {
  casket: CasketInfo;
  characterSkill?: string;
  casketSkill?: string;
  enemySkill?: string;
}

function icon(label: string, glyph: string, onPress?: () => void) {
  const button = createButton({ label: glyph, onPress });
  button.classList.add('battle-icon');
  button.title = label;
  button.setAttribute('aria-label', label);
  return button;
}

function profile(role: CombatRole, state: CombatState, sprites: CombatSprites, info: BattleInfo) {
  const player = role === 'player';
  const unit = state[role];
  const base = state.baseStats[role];
  const gear = info.casket;
  const panel = document.createElement('div');
  panel.className = 'battle-profile';
  const portrait = document.createElement('div');
  portrait.className = 'profile-art';
  for (const src of player ? [sprites.casket, sprites.player] : [sprites.opponent]) {
    const image = new Image();
    image.alt = '';
    image.src = src;
    portrait.append(image);
  }
  const name = document.createElement('h2');
  name.textContent = player ? unit.name + ' и его ' + gear.Name : unit.name;
  panel.append(portrait, name);
  if (player) {
    const resources = document.createElement('p');
    resources.textContent = `Уровень ${state.player.level}  ·  ${state.player.bld} BLD`;
    panel.append(resources);
  }

  const stats = document.createElement('dl');
  if (!player) stats.className = 'enemy-stats';
  function stat(label: string, value: string | number, bonus = 0) {
    const cell = document.createElement('div');
    const key = document.createElement('dt');
    key.textContent = label;
    const amount = document.createElement('dd');
    const strong = document.createElement('strong');
    strong.textContent = String(value);
    amount.append(strong);
    if (bonus) amount.append(' ' + signed(bonus));
    cell.append(key, amount);
    stats.append(cell);
  }
  function attribute(key: 'atk' | 'lck' | 'def', equipment = 0) {
    const raw = base[key] - equipment;
    stat(key.toUpperCase(), raw, unit[key] - raw);
  }
  if (player) {
    stat('STR', state.baseStats.player.str - gear.STR, gear.STR);
    attribute('def', gear.DEF);
    attribute('lck', gear.LCK);
  }
  const extra = statsFromStrength(player ? gear.STR : 0);
  stat('HP', unit.currentHp + '/' + (unit.maxHp - extra.maxHp), extra.maxHp);
  stat('SHLD', unit.shld);
  attribute('atk', extra.atk);
  if (!player) {
    attribute('def');
    attribute('lck');
  }
  panel.append(stats);
  const skills = player ? [['★', info.characterSkill], ['⚰️', info.casketSkill]] : [['💀', info.enemySkill]];
  for (const [symbol, skill] of skills) {
    if (!skill) continue;
    const line = document.createElement('div');
    line.className = 'profile-skill';
    line.textContent = symbol + '  ' + skill;
    panel.append(line);
  }
  return panel;
}

export function createBattleMenu(screen: HTMLElement, arena: HTMLElement, sprites: CombatSprites,
  info: BattleInfo, actions: BattleSettingsActions & { escape: () => void }) {
  const bar = document.createElement('div');
  bar.className = 'battle-menu';
  const dialog = document.createElement('dialog');
  dialog.className = 'battle-window';
  screen.append(bar, dialog);
  let snapshot: CombatState;
  let penalty: EscapePenalty;

  function position() {
    if (!dialog.open) return;
    const confirm = dialog.classList.contains('escape-window');
    const rect = (confirm ? arena : screen).getBoundingClientRect();
    dialog.style.width = rect.width + 'px';
    dialog.style.left = rect.left + 'px';
    dialog.style.top = confirm ? rect.top + 'px' : '0';
    dialog.style.height = confirm ? rect.height + 'px' : 'fit-content';
  }
  const observer = new ResizeObserver(position);
  observer.observe(arena);
  window.addEventListener('scroll', position, true);

  function open(role?: CombatRole) {
    dialog.oncancel = null;
    dialog.classList.toggle('escape-window', !role);
    dialog.replaceChildren();
    if (role) {
      dialog.setAttribute('aria-label', role === 'player' ? 'Игрок' : 'Враг');
      dialog.append(icon('Закрыть', '×', () => dialog.close()), profile(role, snapshot, sprites, info));
    } else {
      arena.scrollIntoView({ block: 'nearest' });
      dialog.setAttribute('aria-label', 'Подтверждение побега');
      const title = document.createElement('h2');
      title.textContent = 'Вы хотите сбежать?';
      const text = document.createElement('p');
      text.textContent = `Ваш штраф составит: ${lossText(penalty.hpLoss, 'HP')} · ${lossText(penalty.bldLoss, 'BLD')}`;
      const choices = document.createElement('div');
      const no = createButton({ label: 'Нет', onPress: () => dialog.close() });
      no.autofocus = true;
      choices.append(createButton({ label: 'Да', onPress: () => {
        dialog.close();
        actions.escape();
      } }), no);
      dialog.append(title, text, choices);
    }
    dialog.showModal();
    position();
    dialog.scrollTop = 0;
  }

  const run = icon('Сбежать', '🏃', () => open());
  const hero = icon('Игрок', '★', () => open('player'));
  const enemy = icon('Враг', '💀', () => open('opponent'));
  const pages = createBattleSettings(dialog, position, actions);
  const help = icon('Как играть', '?', () => pages.openHelp());
  let busy = false;
  let pending = false;
  function requestSettings() {
    pending = busy;
    settings.classList.toggle('battle-icon--pending', pending);
    if (!busy) pages.openSettings();
  }
  const settings = icon('Настройки', '⚙️', requestSettings);
  bar.append(run, hero, enemy, help, settings);
  return {
    lockForEscape() {
      busy = true;
      run.disabled = hero.disabled = enemy.disabled = help.disabled = true;
    },
    reset() {
      pending = false;
      settings.classList.remove('battle-icon--pending');
    },
    render(state: CombatState, turn: TurnInfo, losses: EscapePenalty) {
      snapshot = state;
      penalty = losses;
      run.disabled = !turn.canStart;
      busy = state.player.availableStatPoints > 0 ||
        (turn.phase !== 'preparation' && !(turn.phase === 'completed' && state.status !== 'ongoing'));
      hero.disabled = enemy.disabled = help.disabled = busy;
      if (pending && !busy) requestSettings();
    },
    remove() {
      dialog.close();
      observer.disconnect();
      window.removeEventListener('scroll', position, true);
    },
  };
}
