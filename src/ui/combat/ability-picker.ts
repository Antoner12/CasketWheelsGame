import type { CombatRole } from '../../combat/entity';
import type { Card } from '../../content/library';

export interface AbilityActions {
  abilities: readonly Card<'abilities'>[];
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
    const unavailable = selected?.Type === 'Special' && caster.value !== 'player';
    apply.disabled = !selected || unavailable;
    apply.textContent = unavailable ? 'Оглушение доступно игроку' :
      selected ? 'Применить «' + selected.Name + '»' : 'Нет способностей';
  }

  caster.onchange = refresh;
  apply.onclick = () => actions.cast(selected.ID, caster.value as CombatRole, ([1, 2, 3] as const)[combo.selectedIndex]);
  refresh();
  return element;
}
