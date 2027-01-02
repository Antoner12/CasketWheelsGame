import type { InventoryCatalog, InventorySlot } from '../../combat/inventory';
import { createInventoryEditor } from './inventory';
import type { CombatState } from '../../combat/combat-system';
import { MAX_STRENGTH } from '../../combat/entity';
import type { CombatRole, OpponentStatEdit, PlayerStatEdit } from '../../combat/entity';
import { forceButtons } from './force-buttons';
import type { Modifier, TurnInfo, TurnPhase } from '../../combat/turn';
import type { SlotDistribution } from '../../combat/slots';
import { symbolsByMode } from '../../combat/symbols';
import type { SlotMode, SpinSymbols } from '../../combat/symbols';
import { createButton } from '../button';
import { createEffectEditor } from './effect-editor';
import type { EffectActions } from './effect-editor';
import type { SymbolFaces } from './reels';
import './debugger.css';

import { wagerDescription } from './turn-controls';
import { createAbilityPicker, createSpecialEditor, type AbilityActions } from './ability-picker';

interface DebuggerActions extends EffectActions, AbilityActions {
  rewardsEnabled: boolean;
  toggleRewards: (enabled: boolean) => void;
  forceVictory: () => void;
  catalog: InventoryCatalog;
  setInventorySlot: (slot: InventorySlot, id: string | null) => void;
  toggleDebugModifier: (modifier: Modifier) => void;
  exit: () => void;
  restart: (keepStats: boolean) => void;
  restore: (role: CombatRole) => void;
  resetLevel: () => void;
  setDebugUnkillable: (role: CombatRole, enabled: boolean) => void;
  playerHealLabel: string;
  hasCharacterAbility: boolean;
  grantResource: (key: 'xp' | 'bld', amount: number) => void;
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
  selectingItem: 'Выбор предмета',
  usingItem: 'Предмет',
  spinning: 'Вращение барабанов',
  awaiting: 'Ожидание принятия',
  applying: 'Применение эффектов',
  overTime: 'Длительные эффекты',
  completed: 'Ход завершён',
};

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

function createForceGroup(mode: SlotMode, hasCharacterAbility: boolean, onForce: DebuggerActions['force'], symbolFaces: SymbolFaces) {
  const element = document.createElement('fieldset');
  element.className = 'debugger-forces';
  const legend = document.createElement('legend');
  legend.textContent = mode === 'normal' ? 'Обычные спины' : 'Спины оглушения';
  element.append(legend);

  const buttons = symbolsByMode[mode].flatMap((symbol) => {
    const row = document.createElement('div');
    row.className = 'debugger-forces__row';
    const missing = symbol === 'ABI' && !hasCharacterAbility;
    if (missing) {
      row.title = 'У персонажа нет способности';
      row.classList.add('debugger-forces__missing');
    }
    const name = document.createElement('span');
    name.textContent = symbolFaces[symbol].label;
    const actions = forceButtons(symbolsByMode[mode], symbol, symbolFaces[symbol].label, onForce);
    row.append(name, ...actions);
    element.append(row);
    return actions.map(button => ({ button, missing }));
  });

  return {
    element,
    render(active: boolean, enabled: boolean) {
      element.classList.toggle('debugger-forces--active', active);
      buttons.forEach(({ button, missing }) => { button.disabled = missing || !active || !enabled; });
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
    render(distribution: SlotDistribution, enabled: boolean) {
      const { mode } = distribution;
      element.disabled = !enabled;
      if (mode === currentMode) return;
      currentMode = mode;
      for (const select of selects) {
        select.replaceChildren(...distribution.entries.map(({ symbol }) => {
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
    label: 'Перезапустить бой (без сброса статов)',
    onPress: () => actions.restart(true),
  });
  restartKeepingStats.classList.add('debugger-controls__wide');

  const element = document.createElement('div');
  element.className = 'debugger-controls';
  element.append(
    createButton({ label: 'Выйти', onPress: actions.exit }),
    createButton({ label: 'Перезапустить бой', onPress: () => actions.restart(false) }),

    restartKeepingStats,
  );

  const option = document.createElement('label');
  option.className = 'debugger-immortality debugger-controls__wide';
  const enabled = document.createElement('input');
  enabled.type = 'checkbox';
  enabled.checked = actions.rewardsEnabled;
  enabled.onchange = () => actions.toggleRewards(enabled.checked);
  option.append(enabled, 'Награда после боя');
  const dialog = document.createElement('dialog');
  dialog.className = 'item-hint';
  const enter = createButton({ label: 'Перейти в режим награды', onPress: () => dialog.showModal() });
  enter.classList.add('debugger-controls__wide');
  dialog.append('Это действие принудительно завершит бой вашей победой',
    createButton({ label: 'Да', onPress: () => { dialog.close(); actions.forceVictory(); } }),
    createButton({ label: 'Нет', onPress: () => dialog.close() }));
  element.append(option, enter, dialog);
  return {
    enter, enabled,
    element,
    healPlayer, healOpponent,
    setBusy(busy: boolean, pendingLevel: boolean) {
      element.inert = pendingLevel;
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
      <h2 id="combat-debugger-title">Дебаггер</h2>
      <dl class="debugger-turn">
        <div><dt>Фаза хода</dt><dd data-metric="phase"></dd></div>
        <div class="debug-modifier"><dt>Ставка</dt><dd><button aria-label="Ставка" data-metric="wager"></button></dd></div>
        <div class="debug-modifier"><dt>Ярость</dt><dd><button aria-label="Ярость" data-metric="frenzy"></button></dd></div>
        <div><dt>Реролл</dt><dd data-metric="rerolls"></dd></div>
        <div><dt>Следующий</dt><dd data-metric="cost"></dd></div>
      </dl>
      <div class="debug-tabs" role="tablist" aria-label="Инструменты боя"></div>
    </header>
    <div class="debugger-content">
      <section id="stats-panel">

        <div class="debugger-columns debugger-stats-group"></div>
      </section>
      <section id="spins-panel">
        <h3 id="debugger-force-title">Принудительные спины</h3>
        <div class="debugger-forces-group"></div>

        <h3 id="debugger-monitor-title">Вероятность слотов</h3>
        <dl class="debugger-metrics">
          <div><dt>LCK игрока</dt><dd data-metric="player-luck"></dd></div>
          <div><dt>LCK врага</dt><dd data-metric="enemy-luck"></dd></div>
          <div><dt>Effective LCK</dt><dd data-metric="effective-luck"></dd></div>
          <div><dt>Режим</dt><dd data-metric="mode"></dd></div>
          <div><dt>Оглушение, ходы</dt><dd data-metric="stun"></dd></div>
          <div><dt>Бонус слотов</dt><dd data-metric="stun-bonus"></dd></div>
        </dl>
        <table class="debugger-probabilities">
          <thead><tr><th scope="col">Символ</th><th scope="col">Вес</th><th scope="col">Шанс</th></tr></thead>
          <tbody></tbody>
        </table>
      </section>
      <section id="smp-panel"></section>
      <section id="inventory-panel"></section>
      <section id="battle-panel"></section>
    </div>`;

  const content = element.querySelector<HTMLElement>('.debugger-content')!;
  const tabs = element.querySelector('.debug-tabs')!;
  const panels = Array.from(content.querySelectorAll<HTMLElement>(':scope > section'));
  const buttons = ['Редактор статов', 'Управление спинами', 'СМП', 'Инвентарь', 'Управление боем'].map((name, i) => {
    const button = document.createElement('button');
    const panel = panels[i];
    button.id = panel.id + '-tab';
    button.textContent = name;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', panel.id);
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', button.id);
    button.onclick = () => selectTab(i);
    button.onkeydown = event => {
      const index = ['ArrowLeft', 'ArrowRight', 'Home', 'End'].indexOf(event.key);
      if (index < 0) return;
      event.preventDefault();
      const last = panels.length - 1;
      const next = [(i + last) % panels.length, (i + 1) % panels.length, 0, last][index];
      selectTab(next);
      buttons[next].focus();
    };
    tabs.append(button);
    return button;
  });
  function selectTab(index: number) {
    buttons.forEach((button, i) => {
      button.setAttribute('aria-selected', String(i === index));
      button.tabIndex = i === index ? 0 : -1;
      panels[i].hidden = i !== index;
    });
    content.scrollTop = 0;
  }
  selectTab(0);

  const inventory = createInventoryEditor(element.querySelector('#inventory-panel')!, actions.catalog, actions.setInventorySlot);
  const playerStats = createStatEditor(state.player.name, playerFields, actions.editPlayer);
  const opponentStats = createStatEditor(state.opponent.name, opponentFields, actions.editOpponent);
  const immortality = (['player', 'opponent'] as const).map(role => {
    const label = document.createElement('label');
    label.className = 'debugger-immortality';
    label.title = 'Оставляет 1 HP при каждом смертельном ударе. Игровые стаки сохраняются.';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('aria-label', state[role].name + ' — Бессмертие');
    input.onchange = () => actions.setDebugUnkillable(role, input.checked);
    label.append(input, 'Бессмертие');
    (role === 'player' ? playerStats : opponentStats).element.append(label);
    return (snapshot: CombatState, enabled: boolean) => {
      input.checked = !!snapshot.impacts[role].debugUnkillable;
      input.disabled = !enabled;
    };
  });
  const progression = document.createElement('p');
  progression.className = 'debugger-progression';
  playerStats.element.append(progression);
  element.querySelector('.debugger-stats-group')!.append(playerStats.element, opponentStats.element);

  const custom = createCustomSpin(actions.force, symbolFaces);
  const normalForces = createForceGroup('normal', actions.hasCharacterAbility, actions.force, symbolFaces);
  const stunForces = createForceGroup('stun', actions.hasCharacterAbility, actions.force, symbolFaces);
  const forces = element.querySelector('.debugger-forces-group')!;
  forces.before(custom.element);
  forces.append(normalForces.element, stunForces.element);

  const editor = createEffectEditor(actions);
  const picker = createAbilityPicker(actions);
  const specials = createSpecialEditor(actions);
  editor.element.querySelector('form')!.after(specials.form);
  element.querySelector('#smp-panel')!.append(picker, editor.element);
  const controls = createBattleControls(actions);
  playerStats.element.append(controls.healPlayer);
  opponentStats.element.append(controls.healOpponent);
  const grants: HTMLButtonElement[] = [];
  for (const [key, amount, label] of [['bld', 500, '500 BLD'], ['xp', 10, '10 опыта']] as const) {
    const button = createButton({ label: 'Начислить ' + label });
    button.onclick = () => actions.grantResource(key, amount);
    grants.push(button);
    playerStats.element.append(button);
  }
  const reset = createButton({ label: 'Сбросить уровень', onPress: actions.resetLevel });
  grants.push(reset);
  playerStats.element.append(reset);
  element.querySelector('#battle-panel')!.append(controls.element);

  const phase = element.querySelector('[data-metric="phase"]')!;
  const modifiers = (['wager', 'frenzy'] as const).map(key => {
    const button = element.querySelector<HTMLButtonElement>(`[data-metric="${key}"]`)!;
    button.onclick = () => actions.toggleDebugModifier(key);
    return (turn: TurnInfo) => {
      const active = turn[key].status === 'active';
      button.textContent = active ? 'Вкл' : 'Выкл';
      button.setAttribute('aria-pressed', String(active));
      button.title = active ? 'Отключить без возврата BLD' : 'Включить без списания BLD';
      if (key === 'wager') button.title += '. ' + wagerDescription;
      button.disabled = !turn.canStart;
    };
  });
  const rerolls = element.querySelector('[data-metric="rerolls"]')!;
  const cost = element.querySelector('[data-metric="cost"]')!;
  function luckField(metric: string, edit: (key: 'lck', value: number) => void) {
    const cell = element.querySelector(`[data-metric="${metric}"]`)!;
    const input = document.createElement('input');
    const actual = document.createElement('span');
    input.type = 'number';
    input.setAttribute('aria-label', cell.previousElementSibling!.textContent!);
    cell.append(input, actual);
    let base = '';
    input.oninput = () => {
      if (Number.isSafeInteger(input.valueAsNumber)) edit('lck', input.valueAsNumber);
    };
    input.onblur = () => { input.value = base; };
    return (initial: number, current: number, busy: boolean) => {
      base = String(initial);
      if (input.value !== base) input.value = base;
      input.disabled = busy;
      actual.textContent = current === initial ? '' : ' В бою ' + current;
    };
  }
  const playerLuck = luckField('player-luck', actions.editPlayer);
  const enemyLuck = luckField('enemy-luck', actions.editOpponent);
  const effectiveLuck = element.querySelector('[data-metric="effective-luck"]')!;
  const mode = element.querySelector('[data-metric="mode"]')!;
  const stun = element.querySelector('[data-metric="stun"]')!;
  const stunBonus = element.querySelector('[data-metric="stun-bonus"]')!;
  const table = element.querySelector('tbody')!;

  workspace.append(element);
  workspace.classList.add('game-workspace--debug');

  return {
    render(state: CombatState, distribution: SlotDistribution, turn: TurnInfo) {
      const busy = !turn.canEditStats;
      inventory(state.player.inventory, turn.canStart);
      phase.textContent = phaseNames[turn.phase];
      modifiers.forEach(render => render(turn));
      immortality.forEach(render => render(state, turn.canStart));
      picker.disabled = !turn.canStart;
      specials.render(state, turn.canStart);
      rerolls.textContent = String(turn.rerollCount);
      cost.textContent = `${turn.reroll.cost} BLD`;
      playerStats.render(state.player, state.baseStats.player, busy);
      opponentStats.render(state.opponent, state.baseStats.opponent, busy);
      editor.render(state, turn.canStart);
      progression.textContent = `Уровень ${state.player.level} · свободных очков: ${state.player.availableStatPoints}`;
      playerLuck(state.baseStats.player.lck, state.player.lck, busy);
      enemyLuck(state.baseStats.opponent.lck, state.opponent.lck, busy);
      effectiveLuck.textContent = String(distribution.effectiveLuck);
      mode.textContent = modeNames[distribution.mode];
      stun.textContent = String(state.stunSpinsRemaining);
      stunBonus.textContent = state.stunQueue.length ? '×' + state.stunQueue[0].slotsMultiplier : '—';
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
      custom.render(distribution, canSpin);
      normalForces.render(distribution.mode === 'normal', canSpin);
      stunForces.render(distribution.mode === 'stun', canSpin);
      grants.forEach(button => { button.disabled = busy; });
      controls.enter.disabled = controls.enabled.disabled = !turn.canStart;
      controls.setBusy(busy, state.player.availableStatPoints > 0);
    },
    toggle() {
      if (element.isConnected) element.remove();
      else workspace.append(element);
      workspace.classList.toggle('game-workspace--debug', element.isConnected);
    },
    remove() {
      element.remove();
      workspace.classList.remove('game-workspace--debug');
    },
  };
}
