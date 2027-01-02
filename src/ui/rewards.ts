import { rewardSlots, type RewardRoll, type RewardSymbol } from '../rewards/cards';
import type { Drop, Resources, RewardSession } from '../rewards/session';
import { createButton } from './button';
import { wait, reducedMotion } from './combat/animation';
import { populateArena, type CombatSprites } from './combat/fighter';
import { createReels } from './combat/reels';
import { createTurnControls } from './combat/turn-controls';
import { rewardDebugger } from './reward-debugger';
import './rewards.css';

interface RewardView {
  opponent: { id: string; name: string };
  sprites: CombatSprites;
  landscape?: string;
  done: () => void;
  debug?: { restart: () => void; back: () => void };
}

function resources({ xp, bld }: Resources) {
  return [xp && '+' + xp + ' XP', bld && '+' + bld + ' BLD'].filter(Boolean).join(', ') || '0 XP, 0 BLD';
}

function presentTreasures(arena: HTMLElement, session: RewardSession, drops: Drop[], signal: AbortSignal, summary: HTMLElement, done: () => void) {
  const panel = document.createElement('section');
  panel.className = 'treasure-panel';
  const heading = document.createElement('strong');
  heading.textContent = 'Получено тайников · ' + drops.length;
  const grid = document.createElement('div');
  grid.className = 'treasure-grid';
  grid.setAttribute('aria-live', 'polite');
  const open = createButton({ label: 'Открыть' });
  panel.append(heading, grid, open);
  arena.append(panel);

  function page(start: number) {
    const cells = drops.slice(start, start + 6).map((_, i) => {
      const cell = document.createElement('div');
      cell.setAttribute('aria-label', 'Тайник ' + (start + i + 1));
      return cell;
    });
    grid.replaceChildren(...cells);
    return cells;
  }
  let cells = page(0);
  open.onclick = async () => {
    open.disabled = true;
    open.onclick = null;
    for (const [i, drop] of drops.entries()) {
      if (i && i % 6 === 0) {
        await wait(reducedMotion() ? 800 : 1600, signal);
        if (signal.aborted) return;
        cells = page(i);
      }
      await wait(reducedMotion() ? 100 : 350, signal);
      if (signal.aborted) return;
      const cell = cells[i % 6];
      const id = drop.itemId;
      const { catalog } = session.context;
      const item = id && (catalog.items.get(id) ?? catalog.trinkets.get(id));
      const label = item ? item.Name : '+' + drop.amount + ' ' + drop.reward.toUpperCase();
      const art = document.createElement('span');
      if (item && item.Sprite) {
        const image = new Image(22, 22);
        image.src = 'assets/items/' + item.Sprite;
        image.alt = '';
        art.append(image);
      } else art.textContent = item ? '🎒' : drop.reward === 'xp' ? '⭐' : '⚰️';
      cell.setAttribute('aria-label', 'Тайник ' + (i + 1) + ' — ' + label);
      cell.replaceChildren(art, label);
      cell.classList.add('revealed');
    }
    summary.hidden = false;
    open.textContent = 'Продолжить';
    open.disabled = false;
    open.onclick = () => { open.disabled = true; done(); };
  };
}

export function mountRewards(host: HTMLElement, session: RewardSession, view: RewardView) {
  const screen = document.createElement('section');
  screen.className = 'combat-screen rewards';
  screen.innerHTML = `
    <header class="combat-header"><h1>Наградные слоты</h1></header>
    <div class="reward-totals"></div>
    <div class="combat-stage"><div class="combat-arena"></div></div>
    <div class="combat-machine"></div>
    <section class="reward-receipt" role="status"><strong></strong><div></div></section>
    <div class="reward-summary"></div>`;
  host.append(screen);
  const arena = screen.querySelector<HTMLElement>('.combat-arena')!;
  const fighters = populateArena(arena, { player: session.player, opponent: view.opponent }, view.sprites, view.landscape);
  fighters.opponent.stage.classList.add('fighter--down');
  const totals = screen.querySelector<HTMLElement>('.reward-totals')!;
  const receipt = screen.querySelector<HTMLElement>('.reward-receipt')!;
  receipt.querySelector('strong')!.textContent = 'Победа · ' + view.opponent.name;
  receipt.querySelector('div')!.textContent = 'Вы получили: ' + resources(session.context.granted);
  const summary = screen.querySelector<HTMLElement>('.reward-summary')!;
  summary.textContent = 'Один спин · Удача не влияет на награды';
  const cycle = rewardSlots.map(card => card.symbol);
  const faces = Object.fromEntries(rewardSlots.map(card => [card.symbol, { ...card, code: card.symbol }])) as
    Record<RewardSymbol, typeof rewardSlots[number] & { code: string }>;
  const reels = createReels(faces);
  const controls = createTurnControls({
    spin: () => roll(false), reroll: () => roll(true),
    activate: key => { if (session.activate(key)) render(); },
  });
  screen.querySelector('.combat-machine')!.append(reels.element, controls.abilities, controls.spin);
  const debug = view.debug && rewardDebugger(host.closest<HTMLElement>('.game-workspace')!, session,
    forced => roll(false, forced), view.debug.restart, view.debug.back, render);
  let timeline = new AbortController();
  function render() {
    const p = session.player;
    totals.textContent = p.name + ' · LVL ' + p.level + '   /   ' + p.xp + ' XP   /   ' + p.bld + ' BLD';
    controls.render(session.turn);
    debug?.render();
  }

  async function roll(reroll: boolean, forced?: RewardRoll) {
    const symbols = session.roll(reroll, forced);
    if (!symbols) return;
    timeline.abort();
    timeline = new AbortController();
    const { signal } = timeline;
    render();
    if (forced) screen.scrollIntoView({ block: 'start' });
    await reels.roll(symbols, cycle, signal, session, render);
    if (signal.aborted) return;
    const result = session.accept();
    if (!result) return;
    render();
    controls.spin.textContent = 'Спин завершён';
    reels.highlight(0, result.groups.reduce((n, group) => n + group.reelCount, 0));
    const text = result.groups.map(g => faces[g.action].glyph + ' ×' + g.multiplier).join('   ');
    const notice = document.createElement('div');
    notice.textContent = text + (result.granted.xp || result.granted.bld ? ' · Вы получили: ' + resources(result.granted) : '');
    receipt.append(notice);
    summary.replaceChildren();
    if (result.drops.length) {
      summary.hidden = true;
      const { catalog } = session.context;
      summary.textContent = result.drops.map((drop, index) => {
        const id = drop.itemId;
        const name = id ? (catalog.items.get(id) ?? catalog.trinkets.get(id))!.Name
          : drop.amount + ' ' + drop.reward.toUpperCase();
        return '№' + (index + 1) + ' ' + name;
      }).join(' · ');
      presentTreasures(arena, session, result.drops, signal, summary, view.done);
    } else {
      summary.append(createButton({ label: 'Продолжить', onPress: view.done }));
    }
  }

  render();
  screen.scrollIntoView({ block: 'start' });
  return { remove() { timeline.abort(); debug?.remove(); screen.remove(); } };
}
