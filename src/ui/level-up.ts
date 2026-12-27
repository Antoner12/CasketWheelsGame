import { MAX_STRENGTH, type PlayerEntity, type PrimaryStat } from '../combat/entity';
import type { Library } from '../content/library';
import { levelAbilities } from '../progression';
import { valueText } from './combat/effect-labels';
import { createButton } from './button';
import { reducedMotion } from './combat/animation';
import './level-up.css';

function sparkle(dialog: HTMLDialogElement) {
  if (reducedMotion()) return;
  const sparks = document.createElement('div');
  sparks.className = 'level-sparks';
  sparks.setAttribute('aria-hidden', 'true');
  dialog.append(sparks);
  for (let i = 0; i < 96; i++) {
    const spark = document.createElement('i');
    sparks.append(spark);
    const side = i % 2 ? 1 : -1;
    spark.style.left = side > 0 ? '94%' : '6%';
    const x = side * (Math.random() * 105 - 38);
    const y = 16 + Math.random() * 72;
    const animation = spark.animate([
      { transform: 'translate(0,0)', opacity: 1 },
      { transform: `translate(${x * .65}px, ${-y}px)`, opacity: .8, offset: .55 },
      { transform: `translate(${x}px, ${32 - y}px)`, opacity: 0 },
    ], { delay: i / 95 * 1450, duration: 550 });
    if (i === 95) animation.onfinish = () => sparks.remove();
  }
}

export function createLevelUp(host: HTMLElement, library: Library, choose: (stat: PrimaryStat) => void) {
  const dialog = document.createElement('dialog');
  dialog.className = 'level-up';
  dialog.setAttribute('aria-labelledby', 'level-heading');
  dialog.oncancel = event => event.preventDefault();
  const panel = document.createElement('section');
  dialog.append(panel);
  host.append(dialog);

  function show(player: PlayerEntity, inCombat: boolean, base: Pick<PlayerEntity, PrimaryStat> = player) {
    if (!player.availableStatPoints) {
      dialog.close();
      dialog.querySelector('.level-sparks')?.remove();
      return;
    }
    const opening = !dialog.open;
    const heading = document.createElement('h2');
    heading.id = 'level-heading';
    heading.tabIndex = -1;
    const info = document.createElement('p');
    function list() {
      heading.textContent = 'Новый уровень!';
      info.textContent = `Уровень ${player.level} · Очков для распределения: ${player.availableStatPoints}`;
      panel.replaceChildren(heading, info);
      for (const stat of ['str', 'def', 'lck'] as const) {
        const label = stat.toUpperCase() + '   ' + base[stat] + ' → ' + (base[stat] + 1);
        const button = createButton({ label, onPress: () => confirm(stat, label) });
        button.disabled = base[stat] >= (stat === 'str' ? MAX_STRENGTH : Number.MAX_SAFE_INTEGER);
        const hint = document.createElement('small');
        if (stat === 'str') hint.textContent = 'Полностью восстановить HP до нового максимума';
        else {
          const card = library.abilities.get(levelAbilities[stat])!;
          if (card.Type === 'SMP') {
            const e = card.Effects[0];
            const time = inCombat ? 'сейчас' : 'в начале следующего боя';
            hint.textContent = card.Icon + ' ' + valueText(e.Value) + ' ' + e.Parameter +
              (e.Restore ? ' на ' + e.Stacks + ' хода' : '') + ' · ' + time;
          }
        }
        if (base[stat] !== player[stat]) hint.prepend('В бою ' + player[stat] + ' · ');
        button.append(hint);
        panel.append(button);
      }
      if (dialog.open) heading.focus({ preventScroll: true });
    }
    function confirm(stat: PrimaryStat, label: string) {
      heading.textContent = 'Вы уверены?';
      info.textContent = label;
      const row = document.createElement('div');
      const no = createButton({ label: 'Нет', onPress: list });
      row.append(createButton({ label: 'Да', style: 'primary', onPress: () => choose(stat) }), no);
      panel.replaceChildren(heading, info, row);
      no.focus({ preventScroll: true });
    }
    list();
    if (opening) {
      dialog.showModal();
      heading.focus({ preventScroll: true });
      sparkle(dialog);
    }
  }
  return { show, remove: () => dialog.remove() };
}
