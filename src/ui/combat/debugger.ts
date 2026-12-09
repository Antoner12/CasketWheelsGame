import type { CombatState } from '../../combat/combat-system';
import { MAX_STRENGTH } from '../../combat/entity';
import type { CombatRole, OpponentStatEdit, PlayerStatEdit } from '../../combat/entity';
import type { SlotDistribution } from '../../combat/slots';
import { symbolsByMode } from '../../combat/symbols';
import type { SlotMode, SlotSymbol, SpinMultiplier } from '../../combat/symbols';
import { createButton } from '../button';
import { symbolFaces } from './reels';
import './debugger.css';

interface DebuggerActions {
  exit: () => void;
  restart: (keepStats: boolean) => void;
  restore: (role: CombatRole) => void;
  playerHealLabel: string;
  editPlayer: (key: keyof PlayerStatEdit, value: number) => void;
  editOpponent: (key: keyof OpponentStatEdit, value: number) => void;
  force: (symbol: SlotSymbol, multiplier: SpinMultiplier) => void;
}

type StatField<Key extends string> = {
  readonly label: string;
} & (
  { readonly key: Key; readonly editable: true; readonly min?: number; readonly max?: number } |
  { readonly key: 'atk' | 'maxHp'; readonly editable: false }
);

const playerFields: readonly StatField<keyof PlayerStatEdit>[] = [
  { key: 'str', label: 'STR', editable: true, min: 1, max: MAX_STRENGTH },
  { key: 'lck', label: 'LCK', editable: true },
  { key: 'def', label: 'DEF', editable: true, min: 0 },
  { key: 'atk', label: 'ATK', editable: false },
  { key: 'currentHp', label: 'HP сейчас', editable: true, min: 0 },
  { key: 'maxHp', label: 'HP макс.', editable: false },
  { key: 'xp', label: 'XP', editable: true, min: 0 },
  { key: 'rub', label: 'RUB', editable: true, min: 0 },
];

const opponentFields: readonly StatField<keyof OpponentStatEdit>[] = [
  { key: 'lck', label: 'LCK', editable: true },
  { key: 'atk', label: 'ATK', editable: true, min: 0 },
  { key: 'def', label: 'DEF', editable: true, min: 0 },
  { key: 'currentHp', label: 'HP сейчас', editable: true, min: 0 },
  { key: 'maxHp', label: 'HP макс.', editable: true, min: 1 },
];

const modeNames: Record<SlotMode, string> = { normal: 'Normal', stun: 'Stun' };
const multipliers = [1, 2, 3] as const;
const percent = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 2 });

function createStatEditor<Key extends string>(
  title: string,
  fields: readonly StatField<Key>[],
  onEdit: (key: Key, value: number) => void,
) {
  const element = document.createElement('fieldset');
  element.className = 'debugger-stats';
  const legend = document.createElement('legend');
  legend.textContent = title;
  const grid = document.createElement('div');
  grid.className = 'debugger-stats__fields';
  element.append(legend, grid);

  const controls = fields.map((field) => {
    const label = document.createElement('label');
    label.textContent = field.label;

    const input = document.createElement('input');
    input.type = 'number';
    input.step = '1';
    input.readOnly = !field.editable;
    input.setAttribute('aria-label', `${title} — ${field.label}`);
    let currentValue = '';

    if (field.editable) {
      input.min = String(field.min ?? Number.MIN_SAFE_INTEGER);
      input.max = String(field.max ?? Number.MAX_SAFE_INTEGER);
      input.addEventListener('input', () => {
        if (input.validity.valid && Number.isSafeInteger(input.valueAsNumber)) {
          onEdit(field.key, input.valueAsNumber);
        }
      });
      input.addEventListener('blur', () => { input.value = currentValue; });
    } else {
      label.title = 'Рассчитывается из STR';
      input.title = label.title;
    }

    label.append(input);
    grid.append(label);
    return {
      render(stats: Readonly<Record<Key | 'atk' | 'maxHp', number>>, busy: boolean) {
        currentValue = String(stats[field.key]);
        if (input.value !== currentValue) input.value = currentValue;
        input.disabled = busy && field.editable;
      },
    };
  });

  return {
    element,
    render(stats: Readonly<Record<Key | 'atk' | 'maxHp', number>>, busy: boolean) {
      controls.forEach((control) => control.render(stats, busy));
    },
  };
}

function createForceGroup(mode: SlotMode, onForce: DebuggerActions['force']) {
  const element = document.createElement('fieldset');
  element.className = 'debugger-forces';
  const legend = document.createElement('legend');
  legend.textContent = `${modeNames[mode]} Spins`;
  element.append(legend);

  const buttons = symbolsByMode[mode].flatMap((symbol) => {
    const row = document.createElement('div');
    row.className = 'debugger-forces__row';
    const name = document.createElement('span');
    name.textContent = symbolFaces[symbol].label;
    const actions = multipliers.map((multiplier) => {
      const button = createButton({ label: `×${multiplier}`, onPress: () => onForce(symbol, multiplier) });
      button.setAttribute('aria-label', `${symbolFaces[symbol].label} ×${multiplier}`);
      return button;
    });
    row.append(name, ...actions);
    element.append(row);
    return actions;
  });

  return {
    element,
    render(active: boolean, enabled: boolean) {
      element.classList.toggle('debugger-forces--active', active);
      buttons.forEach((button) => { button.disabled = !active || !enabled; });
    },
  };
}

function createBattleControls(actions: DebuggerActions) {
  const healPlayer = createButton({ label: actions.playerHealLabel, onPress: () => actions.restore('player') });
  const healOpponent = createButton({ label: 'Вылечить врага', onPress: () => actions.restore('opponent') });
  const restartKeepingStats = createButton({
    label: 'Перезапустить бой (без сброса stats)',
    onPress: () => actions.restart(true),
  });
  restartKeepingStats.classList.add('debugger-controls__wide');

  const element = document.createElement('div');
  element.className = 'debugger-controls';
  element.append(
    createButton({ label: 'Выйти', onPress: actions.exit }),
    createButton({ label: 'Перезапустить бой', onPress: () => actions.restart(false) }),
    healPlayer,
    healOpponent,
    restartKeepingStats,
  );

  return {
    element,
    setBusy(busy: boolean) {
      healPlayer.disabled = busy;
      healOpponent.disabled = busy;
    },
  };
}

export function mountCombatDebugger(workspace: HTMLElement, state: CombatState, actions: DebuggerActions) {
  const element = document.createElement('aside');
  element.className = 'combat-debugger';
  element.setAttribute('aria-labelledby', 'combat-debugger-title');
  element.innerHTML = `
    <h2 id="combat-debugger-title">Combat Debugger</h2>
    <div class="debugger-content">
      <section aria-labelledby="debugger-stats-title">
        <h3 id="debugger-stats-title">Stats Editor</h3>
        <div class="debugger-columns debugger-stats-group"></div>
      </section>
      <section aria-labelledby="debugger-monitor-title">
        <h3 id="debugger-monitor-title">Slot Probability Monitor</h3>
        <dl class="debugger-metrics">
          <div><dt>LCK игрока</dt><dd data-metric="player-luck"></dd></div>
          <div><dt>LCK врага</dt><dd data-metric="enemy-luck"></dd></div>
          <div><dt>Effective LCK</dt><dd data-metric="effective-luck"></dd></div>
          <div><dt>Режим</dt><dd data-metric="mode"></dd></div>
          <div><dt>Оглушение, спины</dt><dd data-metric="stun"></dd></div>
        </dl>
        <table class="debugger-probabilities">
          <thead><tr><th scope="col">Символ</th><th scope="col">Вес</th><th scope="col">Шанс</th></tr></thead>
          <tbody></tbody>
        </table>
      </section>
      <section aria-labelledby="debugger-force-title">
        <h3 id="debugger-force-title">Forced Spins</h3>
        <div class="debugger-forces-group"></div>
      </section>
    </div>
    <section class="debugger-battle-controls" aria-labelledby="debugger-controls-title">
      <h3 id="debugger-controls-title">Управление боем</h3>
    </section>`;

  const playerStats = createStatEditor(state.player.name, playerFields, actions.editPlayer);
  const opponentStats = createStatEditor(state.opponent.name, opponentFields, actions.editOpponent);
  const progression = document.createElement('p');
  progression.className = 'debugger-progression';
  playerStats.element.append(progression);
  element.querySelector('.debugger-stats-group')!.append(playerStats.element, opponentStats.element);

  const normalForces = createForceGroup('normal', actions.force);
  const stunForces = createForceGroup('stun', actions.force);
  element.querySelector('.debugger-forces-group')!.append(normalForces.element, stunForces.element);

  const controls = createBattleControls(actions);
  element.querySelector('.debugger-battle-controls')!.append(controls.element);

  const playerLuck = element.querySelector('[data-metric="player-luck"]')!;
  const enemyLuck = element.querySelector('[data-metric="enemy-luck"]')!;
  const effectiveLuck = element.querySelector('[data-metric="effective-luck"]')!;
  const mode = element.querySelector('[data-metric="mode"]')!;
  const stun = element.querySelector('[data-metric="stun"]')!;
  const table = element.querySelector('tbody')!;

  workspace.append(element);
  workspace.classList.add('game-workspace--debug');

  return {
    render(state: CombatState, distribution: SlotDistribution, busy: boolean) {
      playerStats.render(state.player, busy);
      opponentStats.render(state.opponent, busy);
      progression.textContent = `Уровень ${state.player.level} · свободных очков: ${state.player.availableStatPoints}`;
      playerLuck.textContent = String(state.player.lck);
      enemyLuck.textContent = String(state.opponent.lck);
      effectiveLuck.textContent = String(distribution.effectiveLuck);
      mode.textContent = modeNames[distribution.mode];
      stun.textContent = String(state.stunSpinsRemaining);
      table.replaceChildren(...distribution.entries.map(({ symbol, weight, probability }) => {
        const row = document.createElement('tr');
        row.dataset.symbol = symbol;
        const name = document.createElement('th');
        name.scope = 'row';
        name.textContent = `${symbolFaces[symbol].glyph} ${symbolFaces[symbol].label}`;
        row.append(name);
        row.insertCell().textContent = String(weight);
        row.insertCell().textContent = percent.format(probability);
        return row;
      }));
      const canSpin = !busy && state.status === 'ongoing';
      normalForces.render(distribution.mode === 'normal', canSpin);
      stunForces.render(distribution.mode === 'stun', canSpin);
      controls.setBusy(busy);
    },
    remove() {
      element.remove();
      workspace.classList.remove('game-workspace--debug');
    },
  };
}
