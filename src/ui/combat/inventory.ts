import {
  categories, equipmentSlots, optionsFor, trinketSlots,
  type Inventory, type InventoryCatalog, type InventorySlot, type TrinketSlot,
} from '../../combat/inventory';
import { createButton } from '../button';
import { signed } from './effect-labels';
import './inventory.css';

const icons: Record<InventorySlot, string> = {
  armor: '🧥', weapon: '⚔️', charm: '📿', survival: '🛡️', attack: '⚔️', misc: '🎒',
};

function image(file: string) {
  const img = new Image(32, 32);
  img.src = 'assets/items/' + file;
  img.alt = '';
  return img;
}

export function createInventoryEditor(
  panel: HTMLElement, catalog: InventoryCatalog, change: (slot: InventorySlot, id: string | null) => void,
) {
  function group(title: string, slots: readonly InventorySlot[]) {
    const fieldset = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = title;
    fieldset.append(legend);
    panel.append(fieldset);
    return slots.map(slot => {
      const row = document.createElement('label');
      const art = document.createElement('span');
      art.className = 'inventory-art';
      const category = document.createElement('strong');
      category.textContent = categories[slot];
      const select = document.createElement('select');
      select.setAttribute('aria-label', categories[slot]);
      const info = document.createElement('small');
      const cards = optionsFor(catalog, slot);
      select.add(new Option('Пусто', ''));
      for (const card of cards) select.add(new Option(card.Name, card.ID));
      select.onchange = () => change(slot, select.value || null);
      row.append(art, category, select, info);
      fieldset.append(row);
      let shown: string | null | undefined;
      return (inventory: Inventory, enabled: boolean) => {
        select.disabled = !enabled;
        const id = inventory[slot];
        select.value = id ?? '';
        if (shown === id) return;
        shown = id;
        const card = cards.find(c => c.ID === id);
        art.replaceChildren(card?.Sprite ? image(card.Sprite) : icons[slot]);
        row.title = card?.Flavor_Text ?? '';
        info.textContent = !card ? '' : 'Effect' in card ? card.Effect : signed(card.Stat_gain) + ' ' + card.Stat;
      };
    });
  }

  const rows = [
    ...group('Экипировка', equipmentSlots),
    ...group('Боевые предметы', ['survival', 'attack', 'misc']),
  ];
  const reserve = document.createElement('div');
  panel.append(reserve);
  return (inventory: Inventory, enabled: boolean) => {
    rows.forEach(render => render(inventory, enabled));
    const extra = inventory.reserve ?? [];
    reserve.hidden = !extra.length;
    reserve.textContent = 'В запасе · ' + extra.map(id =>
      (catalog.items.get(id) ?? catalog.trinkets.get(id))?.Name ?? id).join(', ');
  };
}

export interface ItemActions {
  catalog: InventoryCatalog;
  openItems: () => void;
  cancelItems: () => void;
  useItem: (slot: TrinketSlot) => void;
}

export function createItemPicker(actions: ItemActions) {
  const hint = document.createElement('dialog');
  hint.className = 'item-hint';
  hint.setAttribute('aria-label', 'Боевые предметы');
  hint.append('Вы сможете использовать боевой предмет в следующей новой серии оглушений',
    createButton({ label: 'Я всё понял', onPress: () => hint.close() }));

  let taps: number[] = [];
  const open = createButton({ label: '⚰️', onPress: () => {
    if (open.getAttribute('aria-disabled') !== 'true') return actions.openItems();
    const now = performance.now();
    taps = taps.filter(time => now - time <= 1500);
    taps.push(now);
    if (taps.length === 3) {
      taps = [];
      hint.showModal();
    }
  } });
  function setLocked(locked: boolean) {
    open.setAttribute('aria-disabled', String(locked));
    if (!locked) taps = [];
  }
  open.classList.add('open-items');
  open.setAttribute('aria-label', 'Открыть гроб');
  open.title = 'Боевые предметы · один за оглушение';
  const slots = document.createElement('div');
  slots.className = 'combat-reels item-slots';
  const choices = document.createElement('div');
  choices.className = 'combat-abilities item-actions';
  const description = document.createElement('div');
  description.className = 'item-description';
  description.setAttribute('role', 'status');
  let selected: TrinketSlot | undefined;
  const apply = createButton({
    label: 'Применить', style: 'primary', disabled: true,
    onPress: () => { if (selected) actions.useItem(selected); },
  });
  const cancel = createButton({ label: 'Отменить', onPress: actions.cancelItems });
  choices.append(apply, cancel);
  const buttons = trinketSlots.map(slot => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'reel item-slot';
    slots.append(button);
    return { slot, button };
  });

  function show(inventory: Inventory) {
    selected = undefined;
    apply.disabled = true;
    description.textContent = 'Выберите боевой предмет';
    for (const { slot, button } of buttons) {
      const id = inventory[slot];
      const card = id ? actions.catalog.trinkets.get(id) : undefined;
      const name = document.createElement('span');
      name.textContent = card?.Name ?? 'Пусто';
      button.disabled = !card;
      button.setAttribute('aria-pressed', 'false');
      button.setAttribute('aria-label', categories[slot] + ' — ' + name.textContent);
      const cross = document.createElement('strong');
      cross.textContent = '×';
      button.replaceChildren(card ? image(card.Sprite) : cross, name);
      button.onclick = card ? () => {
        selected = slot;
        apply.disabled = false;
        description.textContent = card.Effect;
        for (const choice of buttons) choice.button.setAttribute('aria-pressed', String(choice.slot === slot));
      } : null;
    }
    if (buttons.every(({ button }) => button.disabled)) description.textContent = 'Нет боевых предметов';
    (buttons.find(({ button }) => !button.disabled)?.button ?? cancel).focus({ preventScroll: true });
  }
  return { open, slots, choices, description, show, hint, setLocked };
}
