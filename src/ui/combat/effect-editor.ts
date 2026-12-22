import { attributesFor } from '../../combat/battle-stats';
import type { Attribute } from '../../combat/battle-stats';
import type { CombatState } from '../../combat/combat-system';
import type { CombatRole } from '../../combat/entity';
import { magnitude, resolveTarget, restackingModes } from '../../combat/over-time';
import type { ActiveEffect, EffectDefinition, RelativeTarget } from '../../combat/over-time';
import { debugEffect } from './debug-effect';
import { createButton } from '../button';
import { attributes, stackInfo, signed } from './effect-labels';

export interface EffectActions {
  applyEffect: (definitions: readonly EffectDefinition[]) => void;
  removeEffect: (id: string, role: CombatRole) => void;
}

const frequencies = { once: 'Однократно', everyUnit: 'Периодически' };

function effectRow(effect: ActiveEffect, state: CombatState, actions: EffectActions, enabled: boolean) {
  const item = document.createElement('li');
  const name = document.createElement('strong');
  const role = state[effect.target].name;
  name.textContent = `${attributes[effect.attribute].icon} ${effect.name} · ${role}`;
  name.title = effect.id;
  const details = document.createElement('span');
  const lines = [
    `${attributes[effect.attribute].label} ${signed(magnitude(effect))}`,
    frequencies[effect.frequency],
    stackInfo(effect), effect.restacking,
    `База ${signed(effect.value)} · Combo_Stacking ${effect.comboStacking ? '✓' : '—'}`,
    `Restore ${effect.restore ? '✓' : '—'}`,
    `Накоплено ${signed(effect.accumulated)}`,
  ];
  if (effect.ignoreDef) lines.push('Ignore DEF');
  details.textContent = lines.join(' · ');
  const remove = createButton({ label: 'Снять', onPress: () => actions.removeEffect(effect.id, effect.target) });
  remove.disabled = !enabled;
  remove.setAttribute('aria-label', `Снять ${effect.name} · ${role}`);
  item.append(name, details, remove);
  return item;
}

export function createEffectEditor(actions: EffectActions) {
  const element = document.createElement('section');
  element.className = 'effect-editor';
  element.setAttribute('aria-labelledby', 'effect-editor-title');
  element.innerHTML = `
    <h3 id="effect-editor-title">СМП · Статус-эффекты</h3>
    <form novalidate>
      <fieldset>
        <legend>Новый эффект</legend>
        <div class="effect-editor__fields">
          <label>Имя эффекта
            <input name="effectName" type="text" required pattern=".*\\S.*" placeholder="Название" />
          </label>
          <label>Применяет
            <select name="caster">
              <option value="player">Игрок</option>
              <option value="opponent">Враг</option>
            </select>
          </label>
          <label>Цель
            <select name="target">
              <option value="self">На себя</option>
              <option value="opponent">На противника</option>
              <option value="both">На обоих</option>
            </select>
          </label>
          <label>Параметр<select name="attribute"></select></label>
          <label>Изменение
            <input name="value" type="number" step="1" value="-2" required
              min="${Number.MIN_SAFE_INTEGER}" max="${Number.MAX_SAFE_INTEGER}" />
          </label>
          <label>Частота
            <select name="frequency">
              <option value="once">Однократно</option>
              <option value="everyUnit">Периодически</option>
            </select>
          </label>
          <label><span data-count>Стаков / ходов</span>
            <input name="stacks" type="number" min="1" max="${Number.MAX_SAFE_INTEGER}" value="1" required />
          </label>
          <label>Отсчёт
            <select name="unit">
              <option value="turn">Ход</option>
              <option value="attack">Атака</option>
            </select>
          </label>
          <label class="effect-editor__stacking">Restacking<select name="restacking"></select></label>
          <label class="effect-editor__check"><input type="checkbox" name="infinite" />Infinite</label>
          <label class="effect-editor__check"><input type="checkbox" name="restore" />Restore</label>
          <label class="effect-editor__check"><input type="checkbox" name="ignoreDef" />Ignore DEF</label>
          <label class="effect-editor__check"><input type="checkbox" name="comboStacking" />Combo_Stacking</label>
          <div class="effect-buttons">
            <button type="submit" class="menu-button menu-button--primary">Применить</button>
            <button type="button" class="menu-button" data-add>Добавить эффект</button>
          </div>
        </div>
      </fieldset>
    </form>
    <section data-queue hidden><h4>Мультиэффекты</h4><ol class="effect-editor__list"></ol></section>
    <h4>Активные эффекты</h4>
    <p>Нет активных эффектов</p>
    <ul class="effect-editor__list"></ul>
    <h4>Порции щита · SHLD</h4>
    <div class="shield-list"></div>`;

  const form = element.querySelector('form')!;
  const fields = form.querySelector('fieldset')!;
  const select = (name: string) => form.querySelector<HTMLSelectElement>(`select[name="${name}"]`)!;
  const input = (name: string) => form.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  const caster = select('caster');
  const target = select('target');
  const restacking = select('restacking');
  for (const mode of restackingModes) restacking.add(new Option(mode, mode));
  const resolve = () => resolveTarget(caster.value as CombatRole, target.value as RelativeTarget);
  const attribute = select('attribute');
  const frequency = select('frequency');
  const value = input('value');
  const stacks = input('stacks');
  const unit = select('unit');
  const infinite = input('infinite');
  const restore = input('restore');
  const ignoreDef = input('ignoreDef');
  const list = element.querySelector('ul')!;
  const empty = element.querySelector('p')!;

  function updateAttributes() {
    const allowed = attributesFor(resolve());
    const previous = attribute.value as Attribute;
    attribute.replaceChildren(...allowed.map((key) => new Option(attributes[key].label, key)));
    attribute.value = allowed.includes(previous) ? previous : 'currentHp';
  }

  function updateFields() {
    ignoreDef.disabled = attribute.value !== 'currentHp' || !(value.valueAsNumber < 0);
    if (ignoreDef.disabled) ignoreDef.checked = false;
  }

  for (const control of [caster, target]) control.addEventListener('change', () => {
    updateAttributes();
    updateFields();
  });
  attribute.addEventListener('change', updateFields);
  updateAttributes();
  value.addEventListener('input', updateFields);
  updateFields();

  const queue = element.querySelector<HTMLElement>('[data-queue]')!;
  const pending: EffectDefinition[] = [];
  const name = input('effectName');
  const chunks = element.querySelector('.shield-list')!;
  const label = form.querySelector('[data-count]')!;
  unit.onchange = () => { label.textContent = unit.value === 'attack' ? 'Стаков / атак' : 'Стаков / ходов'; };

  function showQueue() {
    queue.hidden = pending.length === 0;
    queue.querySelector('ol')!.replaceChildren(...pending.map((effect, index) => {
      const row = document.createElement('li');
      const target = { player: 'Игрок', opponent: 'Враг', both: 'Оба' }[effect.target];
      const remove = createButton({ label: 'Удалить', onPress: () => {
        pending.splice(index, 1);
        showQueue();
      } });
      remove.setAttribute('aria-label', 'Удалить ' + effect.name);
      row.append(`${index + 1}. ${effect.name} · ${target} · ${attributes[effect.attribute].label} ${signed(effect.value)} · ×${effect.stacks}`, remove);
      return row;
    }));
  }

  function current() {
    return debugEffect({
      name: name.value, comboStacking: input('comboStacking').checked, target: resolve(), attribute: attribute.value as Attribute, value: value.valueAsNumber,
      restacking: restacking.value as EffectDefinition['restacking'],
      frequency: frequency.value as EffectDefinition['frequency'],
      stacks: stacks.valueAsNumber, unit: unit.value as EffectDefinition['unit'],
      infinite: infinite.checked,
      restore: restore.checked,
      ignoreDef: ignoreDef.checked,
    });
  }

  let draft = false;
  form.oninput = () => { draft = true; };
  function resetDraft() {
    form.reset();
    value.value = '';
    attribute.value = 'currentHp';
    label.textContent = 'Стаков / ходов';
    updateAttributes();
    updateFields();
    draft = false;
  }

  form.querySelector<HTMLButtonElement>('[data-add]')!.onclick = () => {
    if (!form.reportValidity()) return;
    pending.push(current());
    showQueue();
    resetDraft();
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    if (fields.disabled) return;
    const include = draft || !pending.length || !!name.value.trim();
    if (include && !form.reportValidity()) return;
    actions.applyEffect(include ? [...pending, current()] : [...pending]);
    if (pending.length) {
      pending.length = 0;
      showQueue();
      resetDraft();
    }
  };

  return {
    element,
    render(state: CombatState, enabled: boolean) {
      fields.disabled = !enabled;
      const portions = [state.player, state.opponent].flatMap(entity =>
        [...entity.shieldChunks].reverse().map(c => {
          const line = document.createElement('p');
          line.textContent = `${entity.name} · #${c.order} · ${c.source} · ${c.remaining} / ${c.initial} SHLD`;
          return line;
        }));
      chunks.replaceChildren(...(portions.length ? portions : ['Нет активных щитов']));
      empty.hidden = state.activeEffects.length > 0;
      list.replaceChildren(...state.activeEffects.map((effect) => effectRow(effect, state, actions, enabled)));
    },
  };
}
