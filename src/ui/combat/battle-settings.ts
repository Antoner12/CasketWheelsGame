import { wagerDescription } from './turn-controls';
import { createButton } from '../button';
import { commandLimit, commands, parseCommand, type BattleCommand } from './console-command';
import { reducedMotion } from './animation';

export interface BattleSettingsActions {
  canExecute: (command: BattleCommand) => boolean;
  execute: Record<BattleCommand, () => void>;
  mainMenu: () => void;
}

export function createBattleSettings(
  dialog: HTMLDialogElement, position: () => void, actions: BattleSettingsActions,
) {
  function show(title: string, page: HTMLElement, focus: HTMLElement, back?: () => void) {
    dialog.classList.remove('escape-window');
    dialog.setAttribute('aria-label', title);
    dialog.replaceChildren(page);
    dialog.oncancel = back ? event => { event.preventDefault(); back(); } : null;
    if (!dialog.open) dialog.showModal();
    position();
    dialog.scrollTop = 0;
    focus.focus({ preventScroll: true });
  }

  const settings = document.createElement('section');
  settings.className = 'battle-settings';
  settings.innerHTML = `
    <header>
      <button type="button" class="menu-button battle-icon" aria-label="Закрыть">×</button>
      <h2>Настройки</h2>
      <button type="button" class="menu-button battle-icon" aria-label="Консоль" title="Консоль">/</button>
    </header>
    <label><input type="checkbox">Здесь будут настройки</label>
    <label><input type="checkbox">Здесь будут настройки</label>`;
  const [close, slash] = settings.querySelectorAll('button');
  const exit = createButton({ label: 'Выйти в главное меню', onPress: confirmExit });
  settings.append(exit);
  close.onclick = () => dialog.close();
  slash.onclick = openConsole;

  function openSettings(focus = close) {
    show('Настройки', settings, focus);
  }

  function openConsole() {
    const form = document.createElement('form');
    form.className = 'battle-console';
    form.innerHTML = `
      <h2>Консоль</h2>
      <input type="text" aria-label="Команда" placeholder="введите команду..."
        autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done">
      <div>
        <button type="button" class="menu-button battle-icon" aria-label="Закрыть консоль">×</button>
        <button type="submit" class="menu-button battle-icon" aria-label="Выполнить команду">✓</button>
      </div>
      <details><summary>Команды</summary><dl></dl></details>`;
    const list = form.querySelector('dl')!;
    for (const [name, description] of Object.entries(commands)) {
      const term = document.createElement('dt');
      const detail = document.createElement('dd');
      term.textContent = name;
      detail.textContent = description;
      list.append(term, detail);
    }
    const input = form.querySelector('input')!;
    input.maxLength = commandLimit;
    const [cancel, submit] = form.querySelectorAll('button');
    const back = () => openSettings(slash);
    cancel.onclick = back;
    form.onsubmit = event => {
      event.preventDefault();
      const command = parseCommand(input.value);
      if (!command || !actions.canExecute(command)) {
        const pressed = reducedMotion() ? { opacity: 0.55 } : { transform: 'translateY(3px)', boxShadow: 'none' };
        submit.animate([{}, pressed, {}], { duration: 200 });
        input.focus();
        return;
      }
      dialog.close();
      actions.execute[command]();
    };
    show('Консоль', form, input, back);
  }

  function confirmExit() {
    const page = document.createElement('section');
    page.className = 'battle-exit';
    page.innerHTML = '<h2>Вы уверены?</h2><p>Вы потеряете свой прогресс</p>';
    const back = () => openSettings(exit);
    const no = createButton({ label: 'Нет', onPress: back });
    page.append(createButton({ label: 'Да', onPress: () => {
      dialog.close();
      actions.mainMenu();
    } }), no);
    show('Выход в главное меню', page, no, back);
  }

  function openHelp() {
    const page = document.createElement('section');
    page.className = 'battle-help';
    page.innerHTML = `
      <h2>Как играть</h2>
      <p><strong>Крутите слоты, чтобы победить своего врага!</strong></p>
      <p>Составляйте комбинации из одинаковых символов <strong>слева направо</strong>, чтобы усилить выпадающие слоты. Но помните, что Ваш враг тоже так умеет!</p>
      <p><strong>Ставка.</strong> ${wagerDescription}.</p>
      <p>В режиме <strong>Ярости</strong> в зачёт идут все символы, выпавшие в слот-машине.</p>
      <p>Показатели здоровья размещены над сражающимися, а журнал боя позволит Вам не потеряться.</p>
      <p>Успехов!</p>`;
    const thanks = createButton({ label: 'Спасибо, я всё понял', style: 'primary', onPress: () => dialog.close() });
    page.append(thanks);
    show('Как играть', page, thanks);
  }

  return { openSettings, openHelp };
}
