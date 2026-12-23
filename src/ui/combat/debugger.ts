import type { CombatState } from '../../combat/combat-system';
import { MAX_STRENGTH } from '../../combat/entity';
import type { CombatRole, OpponentStatEdit, PlayerStatEdit } from '../../combat/entity';
import { forceSpin } from '../../combat/forced-spin';
import type { TurnInfo, TurnPhase } from '../../combat/turn';
import type { SlotDistribution } from '../../combat/slots';
import { symbolsByMode } from '../../combat/symbols';
import type { SlotMode, SpinSymbols } from '../../combat/symbols';
import { createButton } from '../button';
import { createEffectEditor } from './effect-editor';
import type { EffectActions } from './effect-editor';
import type { SymbolFaces } from './reels';
import './debugger.css';

interface DebuggerActions extends EffectActions {
  exit: () => void;
  restart: (keepStats: boolean) => void;
  restore: (role: CombatRole) => void;
  playerHealLabel: string;
  editPlayer: (key: keyof PlayerStatEdit, value: number) => void;
  editOpponent: (key: keyof OpponentStatEdit, value: number) => void;
  force: (symbols: SpinSymbols) => void;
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
  { key: 'bld', label: 'BLD', editable: true, min: 0 },
];

const opponentFields: readonly StatField<keyof OpponentStatEdit>[] = [
  { key: 'lck', label: 'LCK', editable: true },
  { key: 'atk', label: 'ATK', editable: true, min: 0 },
  { key: 'def', label: 'DEF', editable: true, min: 0 },
  { key: 'currentHp', label: 'HP сейчас', editable: true, min: 0 },
  { key: 'maxHp', label: 'HP макс.', editable: true, min: 1 },
];

const modeNames: Record<SlotMode, string> = { normal: 'Обычный', stun: 'Оглушение' };
const phaseNames: Record<TurnPhase, string> = {
  preparation: 'Подготовка к спину',
  spinning: 'Вращение барабанов',
  awaiting: 'Ожидание принятия',
  applying: 'Применение эффектов',
  overTime: 'Длительные эффекты',
  completed: 'Ход завершён',
};
const multipliers = [1, 2, 3] as const;
const percent = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 2 });

function createStatEditor<Key extends string>(
  title: string,
  fields: readonly StatField<Key>[],
  onEdit: (key: Key, value: number) => void,
) {
  type Stats = Readonly<Record<Key | 'atk' | 'maxHp', number>>;
  const element = document.createElement('fieldset');
  element.className = 'debugger-stats';
  const legend = document.createElement('legend');
  legend.textContent = title;
  const grid = document.createElement('div');
  grid.className = 'debugger-stats__fields';
  grid.innerHTML = '<div class="debugger-stats__head"><span>Параметр</span><span>База</span><span>В бою</span></div>';
  element.append(legend, grid);

  const controls = fields.map((field) => {
    const label = document.createElement('label');
    const caption = document.createElement('span');
    caption.textContent = field.label;
    const effective = document.createElement('strong');
    effective.dataset.stat = field.key;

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

    label.append(caption, input, effective);
    grid.append(label);
    return {
      render(stats: Stats, base: Partial<Stats>, busy: boolean) {
        const actual = stats[field.key];
        const initial = base[field.key];
        currentValue = String(initial ?? actual);
        label.classList.toggle('debugger-stats__resource', initial === undefined);
        effective.hidden = initial === undefined;
        effective.textContent = String(actual);
        effective.classList.toggle('stat-modified', actual !== initial);
        if (input.value !== currentValue) input.value = currentValue;
        input.disabled = busy && field.editable;
      },
    };
  });

  return {
    element,
    render(stats: Stats, base: Partial<Stats>, busy: boolean) {
      controls.forEach((control) => control.render(stats, base, busy));
    },
  };
}

function createForceGroup(mode: SlotMode, onForce: DebuggerActions['force'], symbolFaces: SymbolFaces) {
  const element = document.createElement('fieldset');
  element.className = 'debugger-forces';
  const legend = document.createElement('legend');
  legend.textContent = mode === 'normal' ? 'Обычные спины' : 'Спины оглушения';
  element.append(legend);

  const buttons = symbolsByMode[mode].flatMap((symbol) => {
    const row = document.createElement('div');
    row.className = 'debugger-forces__row';
    const name = document.createElement('span');
    name.textContent = symbolFaces[symbol].label;
    const actions = multipliers.map((multiplier) => {
      const button = createButton({
        label: `×${multiplier}`,
        onPress: () => onForce(forceSpin(symbolsByMode[mode], symbol, multiplier)),
      });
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

function createCustomSpin(onForce: DebuggerActions['force'], symbolFaces: SymbolFaces) {
  const element = document.createElement('fieldset');
  element.className = 'debugger-custom';
  const legend = document.createElement('legend');
  legend.textContent = 'Своя комбинация';
  element.append(legend);
  const selects = [1, 2, 3].map((number) => {
    const select = document.createElement('select');
    select.setAttribute('aria-label', `Барабан ${number}`);
    element.append(select);
    return select;
  });
  const button = createButton({
    label: 'Крутить',
    onPress: () => onForce([selects[0].value, selects[1].value, selects[2].value] as SpinSymbols),
  });
  element.append(button);
  let currentMode: SlotMode | undefined;
  return {
    element,
    render(mode: SlotMode, enabled: boolean) {
      element.disabled = !enabled;
      if (mode === currentMode) return;
      currentMode = mode;
      for (const select of selects) {
        select.replaceChildren(...symbolsByMode[mode].map((symbol) => {
          const face = symbolFaces[symbol];
          const option = new Option(`${face.glyph} ${face.code}`, symbol);
          option.title = face.label;
          return option;
        }));
      }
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

export function mountCombatDebugger(
  workspace: HTMLElement, state: CombatState, symbolFaces: SymbolFaces, actions: DebuggerActions,
) {
  const element = document.createElement('aside');
  element.className = 'combat-debugger';
  element.setAttribute('aria-labelledby', 'combat-debugger-title');
  element.innerHTML = `
    <header>
      <h2 id="combat-debugger-title">Combat Debugger</h2>
      <dl class="debugger-turn">
        <div><dt>Фаза хода</dt><dd data-metric="phase"></dd></div>
        <div><dt>Ставка</dt><dd data-metric="wager"></dd></div>
        <div><dt>Ярость</dt><dd data-metric="frenzy"></dd></div>
        <div><dt>Реролл</dt><dd data-metric="rerolls"></dd></div>
        <div><dt>Следующий</dt><dd data-metric="cost"></dd></div>
      </dl>
    </header>
    <div class="debugger-content">
      <section aria-labelledby="debugger-stats-title">
        <h3 id="debugger-stats-title">Редактор статов</h3>
        <div class="debugger-columns debugger-stats-group"></div>
      </section>
      <section aria-labelledby="debugger-force-title">
        <h3 id="debugger-force-title">Принудительные спины</h3>
        <div class="debugger-forces-group"></div>
      </section>
      <section aria-labelledby="debugger-monitor-title">
        <h3 id="debugger-monitor-title">Вероятность слотов</h3>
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

  const custom = createCustomSpin(actions.force, symbolFaces);
  const normalForces = createForceGroup('normal', actions.force, symbolFaces);
  const stunForces = createForceGroup('stun', actions.force, symbolFaces);
  const forces = element.querySelector('.debugger-forces-group')!;
  forces.before(custom.element);
  forces.append(normalForces.element, stunForces.element);

  const editor = createEffectEditor(actions);
  element.querySelector('[aria-labelledby="debugger-monitor-title"]')!.before(editor.element);
  const controls = createBattleControls(actions);
  element.querySelector('.debugger-battle-controls')!.append(controls.element);

  const phase = element.querySelector('[data-metric="phase"]')!;
  const wager = element.querySelector('[data-metric="wager"]')!;
  const frenzy = element.querySelector('[data-metric="frenzy"]')!;
  const rerolls = element.querySelector('[data-metric="rerolls"]')!;
  const cost = element.querySelector('[data-metric="cost"]')!;
  const playerLuck = element.querySelector('[data-metric="player-luck"]')!;
  const enemyLuck = element.querySelector('[data-metric="enemy-luck"]')!;
  const effectiveLuck = element.querySelector('[data-metric="effective-luck"]')!;
  const mode = element.querySelector('[data-metric="mode"]')!;
  const stun = element.querySelector('[data-metric="stun"]')!;
  const table = element.querySelector('tbody')!;

  workspace.append(element);
  workspace.classList.add('game-workspace--debug');

  return {
    render(state: CombatState, distribution: SlotDistribution, turn: TurnInfo) {
      const busy = !turn.canEditStats;
      phase.textContent = phaseNames[turn.phase];
      wager.textContent = turn.wager.status === 'active' ? 'Вкл' : 'Выкл';
      frenzy.textContent = turn.frenzy.status === 'active' ? 'Вкл' : 'Выкл';
      rerolls.textContent = String(turn.rerollCount);
      cost.textContent = `${turn.reroll.cost} BLD`;
      playerStats.render(state.player, state.baseStats.player, busy);
      opponentStats.render(state.opponent, state.baseStats.opponent, busy);
      editor.render(state, turn.canStart);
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
      const canSpin = turn.canStart;
      custom.render(distribution.mode, canSpin);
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
