import { drawSymbol } from '../combat/slots';
import { rewardSlots, rewardPool, type RewardRoll } from '../rewards/cards';
import type { RewardSession } from '../rewards/session';
import { createButton } from './button';
import { forceButtons } from './combat/force-buttons';

export function rewardDebugger(workspace: HTMLElement, session: RewardSession, force: (roll: RewardRoll) => void,
  restart: () => void, back: () => void, update: () => void) {
  const panel = document.createElement('aside');
  panel.className = 'combat-debugger reward-debugger';
  panel.innerHTML = `<h2>Дебаггер наград · RewDeb</h2>
    <div class="debugger-content">
      <fieldset class="debugger-stats"><legend>Параметры</legend><div class="debugger-columns"></div></fieldset>
      <section class="reward-weights"></section>
      <fieldset class="debugger-forces debugger-forces--active"><legend>Принудительные спины</legend></fieldset>
      <small>? — первый символ задан, остальные случайны.</small>
      <div class="debugger-controls"></div>
    </div>`;
  const inputs = ([['xp','XP_Bounty'], ['bld','Bld_Bounty'], ['blood','BLD'], ['level','LVL']] as const).map(([key,title]) => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'number';
    input.min = key === 'level' ? '1' : '0';
    input.onchange = () => { session.edit(key, input.valueAsNumber); update(); };
    label.append(title, input);
    panel.querySelector('.debugger-columns')!.append(label);
    return () => {
      input.value = String(key === 'blood' ? session.player.bld : key === 'level' ? session.player.level : session.bounty[key]);
      input.disabled = !session.turn.canStart;
    };
  });

  function weights(title: string, cards: readonly { weight: number; label: string }[], total: number) {
    const list = document.createElement('section');
    const heading = document.createElement('h3');
    heading.textContent = title;
    list.append(heading);
    for (const card of cards) {
      const row = document.createElement('div');
      const value = document.createElement('b');
      value.textContent = card.weight + ' · ' + Number((100 * card.weight / total).toFixed(1)) + '%';
      row.append(card.label, value);
      list.append(row);
    }
    panel.querySelector('.reward-weights')!.append(list);
  }
  weights('Веса слотов', rewardSlots, rewardPool.totalWeight);
  weights('Веса тайников', session.pool.entries, session.pool.totalWeight);
  const buttons = rewardSlots.flatMap(({ symbol, label, glyph }) => {
    const row = document.createElement('div');
    row.className = 'debugger-forces__row';
    const name = document.createElement('span');
    name.textContent = glyph + ' ' + label;
    const random = createButton({ label: '?', onPress: () => force([symbol, drawSymbol(rewardPool, Math.random), drawSymbol(rewardPool, Math.random)]) });
    random.setAttribute('aria-label', label + ' со случайным продолжением');
    const group = [...forceButtons(rewardSlots.map(c => c.symbol), symbol, label, force), random];
    row.append(name, ...group);
    panel.querySelector('.debugger-forces')!.append(row);
    return group;
  });
  panel.querySelector('.debugger-controls')!.append(
    createButton({ label: 'Перезапуск', onPress: restart }),
    createButton({ label: 'К настройке', onPress: back }),
  );
  workspace.append(panel);
  workspace.classList.add('game-workspace--debug');
  return {
    render() {
      inputs.forEach(sync => sync());
      buttons.forEach(button => { button.disabled = !session.turn.canStart; });
    },
    remove() {
      panel.remove();
      workspace.classList.remove('game-workspace--debug');
    },
  };
}
