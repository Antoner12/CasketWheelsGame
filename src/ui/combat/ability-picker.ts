import { canCast } from '../../content/ability';
import type { CombatState } from '../../combat/combat-system';
import { impactKinds } from '../../combat/impacts';
import { impactLabels } from './effect-labels';
import type { CombatRole } from '../../combat/entity';
import type { Card } from '../../content/library';

export interface AbilityActions {
  abilities: readonly Card<'abilities'>[];
  grant: (id: string, target: CombatRole, stacks: number) => void;
  cast: (id: string, caster: CombatRole, multiplier: 1 | 2 | 3) => void;
}

export function createAbilityPicker(actions: AbilityActions) {
  const element = document.createElement('fieldset');
  element.className = 'ability-picker';
  element.innerHTML = `
    <legend>Библиотека способностей</legend>
    <div class="ability-list" role="group" aria-label="Способности"></div>
    <div class="ability-action">
      <label>Применяет
        <select><option value="player">Игрок</option><option value="opponent">Враг</option></select>
      </label>
      <label class="combo-choice"><span>Комбо</span>
        <select aria-label="Комбо"><option>×1</option><option>×2</option><option>×3</option></select>
      </label>
      <button type="button"></button>
    </div>`;
  const caster = element.querySelector('select')!;
  const choice = element.querySelector<HTMLElement>('.combo-choice')!;
  const combo = choice.querySelector('select')!;
  const apply = element.querySelector('button')!;
  const list = element.querySelector('.ability-list')!;
  let selected = actions.abilities[0];
  const buttons = actions.abilities.map(card => {
    const button = document.createElement('button');
    button.type = 'button';
    if (card.Description) button.title = card.Description;
    button.textContent = card.Icon + ' ' + card.Name;
    button.onclick = () => { selected = card; refresh(); };
    list.append(button);
    return button;
  });

  function refresh() {
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(actions.abilities[i] === selected)));
    const stacks = selected?.Type === 'SMP' ? selected.Effects.some(e => e.Combo_Stacking) : selected?.Combo;
    combo.disabled = !stacks;
    if (!stacks) combo.selectedIndex = 0;
    choice.title = stacks ? '' : 'Без комбостакинга';
    choice.querySelector('span')!.textContent = choice.title || 'Комбо';
    const unavailable = selected && !canCast(selected, caster.value as CombatRole);
    apply.disabled = !selected || unavailable;
    apply.textContent = unavailable ? (selected.Type === 'Special' ? 'Оглушение доступно игроку' : 'Недоступно для этого бойца') :
      selected ? 'Применить «' + selected.Name + '»' : 'Нет способностей';
  }

  caster.onchange = refresh;
  apply.onclick = () => actions.cast(selected.ID, caster.value as CombatRole, ([1, 2, 3] as const)[combo.selectedIndex]);
  refresh();
  return element;
}

export function createSpecialEditor(actions: AbilityActions) {
  const form = document.createElement('form');
  form.className = 'special-editor';
  form.innerHTML = `
    <fieldset>
      <legend>Особые эффекты</legend>
      <div class="effect-editor__fields">
        <label>Эффект<select name="special"></select></label>
        <label>На кого<select name="recipient">
          <option value="opponent">Враг</option>
          <option value="player">Игрок</option>
        </select></label>
        <label>Стаков<input type="number" name="count" value="1" min="1" step="1" required /></label>
        <button type="submit" class="menu-button">Наложить</button>
      </div>
      <output aria-live="polite"></output>
    </fieldset>`;
  const fieldset = form.querySelector('fieldset')!;
  const effect = form.querySelector<HTMLSelectElement>('[name="special"]')!;
  const recipient = form.querySelector<HTMLSelectElement>('[name="recipient"]')!;
  const count = form.querySelector('input')!;
  count.max = String(Number.MAX_SAFE_INTEGER);
  const specials = actions.abilities
    .filter(card => card.Type === 'Special')
    .filter(card => card.Mechanic !== 'SelfCleanse' && card.Mechanic !== 'Cleanse');
  for (const card of specials) effect.add(new Option(card.Icon + ' ' + card.Name, card.ID));
  function refresh() {
    const mechanic = specials[effect.selectedIndex]?.Mechanic;
    const stun = mechanic === 'stun';
    count.readOnly = mechanic === 'AbiSwap';
    if (count.readOnly) count.value = '1';
    recipient.options[1].disabled = stun;
    if (stun) recipient.value = 'opponent';
  }
  effect.onchange = refresh;
  refresh();
  form.onsubmit = event => {
    event.preventDefault();
    if (!fieldset.disabled && effect.value) {
      actions.grant(effect.value, recipient.value as CombatRole, count.valueAsNumber);
    }
  };
  const summary = form.querySelector('output')!;
  return {
    form,
    render(state: CombatState, enabled: boolean) {
      fieldset.disabled = !enabled;
      const lines: string[] = [];
      for (const role of ['player', 'opponent'] as const) {
        const statuses: string[] = [];
        if (role === 'opponent' && state.stunSpinsRemaining && state.status === 'ongoing') {
          statuses.push('Оглушение ×' + state.stunSpinsRemaining);
        }
        for (const kind of impactKinds) {
          const count = state.impacts[role][kind];
          if (count) statuses.push(impactLabels[kind].name + ' ×' + count);
        }
        if (state.impacts[role].debugUnkillable) statuses.push('Бессмертие ∞ (дебаггер)');
        if (statuses.length) lines.push(state[role].name + ' · ' + statuses.join(', '));
      }
      const text = lines.join('\n');
      if (summary.value !== text) summary.value = text;
    },
  };
}
