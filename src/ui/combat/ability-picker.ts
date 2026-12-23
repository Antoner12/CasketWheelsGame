import type { CombatRole } from '../../combat/entity';
import type { Card } from '../../content/library';

export interface AbilityActions {
  abilities: readonly Card<'abilities'>[];
  cast: (id: string, caster: CombatRole) => void;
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
      <button type="button"></button>
    </div>`;
  const caster = element.querySelector('select')!;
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
    const unavailable = selected?.Type === 'Special' && caster.value !== 'player';
    apply.disabled = !selected || unavailable;
    apply.textContent = unavailable ? 'Оглушение доступно игроку' :
      selected ? 'Применить «' + selected.Name + '»' : 'Нет способностей';
  }

  caster.onchange = refresh;
  apply.onclick = () => actions.cast(selected.ID, caster.value as CombatRole);
  refresh();
  return element;
}
