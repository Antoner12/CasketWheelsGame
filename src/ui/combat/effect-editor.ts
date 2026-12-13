import { attributesFor } from '../../combat/battle-stats';
import type { Attribute, EffectTarget } from '../../combat/battle-stats';
import type { CombatState } from '../../combat/combat-system';
import type { CombatRole } from '../../combat/entity';
import type { ActiveEffect, EffectDefinition } from '../../combat/over-time';
import { createButton } from '../button';
import { attributes, remaining, signed } from './effect-labels';

export interface EffectActions {
  applyEffect: (definition: EffectDefinition) => void;
  removeEffect: (id: string, role: CombatRole) => void;
}

const frequencies = { once: 'Once', everyTurn: 'Every Turn' };

function effectRow(effect: ActiveEffect, state: CombatState, actions: EffectActions, enabled: boolean) {
  const item = document.createElement('li');
  const name = document.createElement('strong');
  const role = state[effect.target].name;
  name.textContent = `${effect.icon} ${effect.name} · ${role}`;
  name.title = effect.id;
  const details = document.createElement('span');
  const lines = [
    `${attributes[effect.attribute].label} ${signed(effect.value)}`,
    frequencies[effect.frequency],
    `Осталось ходов ${remaining(effect)}`,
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
    <h3 id="effect-editor-title">Over-Time Effects</h3>
    <form>
      <fieldset>
        <legend>Новый эффект</legend>
        <div class="effect-editor__fields">
          <label>Цель
            <select name="target">
              <option value="player">Player</option>
              <option value="opponent">Enemy</option>
              <option value="both">Both</option>
            </select>
          </label>
          <label>Атрибут<select name="attribute"></select></label>
          <label>Изменение
            <input name="value" type="number" step="1" value="-2" required
              min="${Number.MIN_SAFE_INTEGER}" max="${Number.MAX_SAFE_INTEGER}" />
          </label>
          <label>Частота
            <select name="frequency">
              <option value="once">Once</option>
              <option value="everyTurn">Every Turn</option>
            </select>
          </label>
          <label>Длительность
            <input name="duration" type="number" min="1" max="${Number.MAX_SAFE_INTEGER}" value="3" required />
          </label>
          <label class="effect-editor__check"><input type="checkbox" name="infinite" />Infinite</label>
          <label class="effect-editor__check"><input type="checkbox" name="restore" />Restore</label>
          <label class="effect-editor__check"><input type="checkbox" name="ignoreDef" />Ignore DEF</label>
          <button type="submit" class="menu-button menu-button--primary">Применить</button>
        </div>
      </fieldset>
    </form>
    <h4>Активные эффекты</h4>
    <p>Нет активных эффектов</p>
    <ul class="effect-editor__list"></ul>`;

  const form = element.querySelector('form')!;
  const fields = form.querySelector('fieldset')!;
  const select = (name: string) => form.querySelector<HTMLSelectElement>(`select[name="${name}"]`)!;
  const input = (name: string) => form.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  const target = select('target');
  const attribute = select('attribute');
  const frequency = select('frequency');
  const value = input('value');
  const duration = input('duration');
  const infinite = input('infinite');
  const restore = input('restore');
  const ignoreDef = input('ignoreDef');
  const list = element.querySelector('ul')!;
  const empty = element.querySelector('p')!;

  function updateAttributes() {
    const allowed = attributesFor(target.value as EffectTarget);
    const previous = attribute.value as Attribute;
    attribute.replaceChildren(...allowed.map((key) => new Option(attributes[key].label, key)));
    attribute.value = allowed.includes(previous) ? previous : 'currentHp';
  }

  let finiteDuration = '3';
  function updateFields() {
    const once = frequency.value === 'once';
    infinite.disabled = once;
    if (once) infinite.checked = false;
    restore.disabled = infinite.checked;
    if (restore.disabled) restore.checked = false;
    const instant = once && !restore.checked;
    if (!duration.disabled && duration.validity.valid) finiteDuration = duration.value;
    duration.disabled = instant || infinite.checked;
    duration.value = instant ? '1' : infinite.checked ? '' : finiteDuration;
    duration.placeholder = infinite.checked ? '∞' : '';
    ignoreDef.disabled = attribute.value !== 'currentHp' || !(value.valueAsNumber < 0);
    if (ignoreDef.disabled) ignoreDef.checked = false;
  }

  target.addEventListener('change', updateAttributes);
  for (const control of [target, attribute, frequency, restore, infinite]) {
    control.addEventListener('change', updateFields);
  }
  value.addEventListener('input', updateFields);
  updateAttributes();
  updateFields();

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (fields.disabled || !form.reportValidity()) return;
    const key = attribute.value as Attribute;
    const amount = value.valueAsNumber;
    const turns = infinite.checked ? 1 : duration.valueAsNumber;
    const options = [key, amount, frequency.value, turns, infinite.checked, restore.checked, ignoreDef.checked];
    // The target is a separate stacking key. Applying the same recipe to Both
    // can extend a previous player-only application.
    actions.applyEffect({
      id: 'debug.' + options.join('.'),
      name: `Тест · ${attributes[key].label} ${signed(amount)}`,
      icon: attributes[key].icon,
      target: target.value as EffectTarget,
      attribute: key,
      value: amount,
      frequency: frequency.value as EffectDefinition['frequency'],
      duration: turns,
      infinite: infinite.checked,
      restore: restore.checked,
      ignoreDef: ignoreDef.checked,
    });
  });

  return {
    element,
    render(state: CombatState, enabled: boolean) {
      fields.disabled = !enabled;
      empty.hidden = state.activeEffects.length > 0;
      list.replaceChildren(...state.activeEffects.map((effect) => effectRow(effect, state, actions, enabled)));
    },
  };
}
