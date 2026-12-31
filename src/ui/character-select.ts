import type { Card, Library } from '../content/library';
import { createButton } from './button';
import './character-select.css';

interface Actions {
  start(character: Card<'characters'>, name: string): void;
  back(): void;
}

export function mountCharacterSelect(host: HTMLElement, library: Library, ids: string[], actions: Actions) {
  const screen = document.createElement('section');
  screen.className = 'menu-screen character-select';
  screen.innerHTML = `
    <form class="menu-content" autocomplete="off">
      <h1 class="menu-heading" tabindex="-1">Выбор персонажа</h1>
      <div class="character-options" role="group" aria-label="Персонаж"></div>
      <div class="character-info" aria-live="polite">
        <dl>
          <div><dt>STR</dt><dd></dd></div>
          <div><dt>DEF</dt><dd></dd></div>
          <div><dt>LCK</dt><dd></dd></div>
        </dl>
        <p>Способность <strong></strong></p>
        <p class="character-flavor"></p>
      </div>
      <label>Имя<input name="playerName" required placeholder="Введите имя" spellcheck="false"></label>
      <div class="menu-actions"></div>
    </form>
    <dialog class="battle-window character-confirm" aria-labelledby="confirm-title">
      <h2 id="confirm-title">Всё верно?</h2>
      <p></p>
      <div></div>
    </dialog>`;

  const form = screen.querySelector('form')!;
  const input = form.querySelector('input')!;
  const options = form.querySelector('.character-options')!;
  const stats = form.querySelectorAll('dd');
  const ability = form.querySelector('strong')!;
  const flavor = form.querySelector('.character-flavor')!;
  const cards = ids.map(id => library.characters.get(id)!);
  let selected = cards[0];

  const buttons = cards.map(card => {
    const button = createButton({ label: card.Name, onPress: () => select(card) });
    const sprite = document.createElement('img');
    sprite.alt = '';
    sprite.src = 'assets/characters/' + card.Sprite;
    button.prepend(sprite);
    return button;
  });
  options.append(...buttons);

  function select(card: Card<'characters'>) {
    selected = card;
    buttons.forEach((button, index) => button.setAttribute('aria-pressed', String(cards[index] === card)));
    stats[0].textContent = String(card.STR);
    stats[1].textContent = String(card.DEF);
    stats[2].textContent = String(card.LCK);
    ability.textContent = card.Ability ? library.abilities.get(card.Ability)!.Name : 'Нет';
    flavor.textContent = card.Flavor_Text;
  }

  const start = createButton({ label: 'Начать игру', style: 'primary', disabled: true });
  start.type = 'submit';
  const back = createButton({ label: 'Назад', style: 'back', onPress: actions.back });
  form.querySelector('.menu-actions')!.append(start, back);
  const confirm = screen.querySelector('dialog')!;
  const yes = createButton({
    label: 'Да', style: 'primary',
    onPress() {
      if (!confirm.open) return;
      start.disabled = true;
      confirm.close();
      actions.start(selected, input.value.trim());
    },
  });
  const no = createButton({ label: 'Нет', onPress: () => confirm.close() });
  confirm.querySelector('div')!.append(yes, no);
  input.oninput = () => { start.disabled = !input.value.trim(); };
  form.onsubmit = event => {
    event.preventDefault();
    const name = input.value.trim();
    if (!name || start.disabled || confirm.open) return;
    confirm.querySelector('p')!.textContent = selected.Name + ' · ' + name;
    confirm.showModal();
  };

  select(selected);
  host.replaceChildren(screen);
  form.querySelector('h1')!.focus();
  return { remove: () => screen.remove() };
}
