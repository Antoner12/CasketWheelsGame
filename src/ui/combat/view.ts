import { createItemPicker, type ItemActions } from './inventory';
import type { CombatState, EscapePenalty, SpinEffect, SpinResult, TurnResult } from '../../combat/combat-system';
import type { CombatRole } from '../../combat/entity';
import type { TurnInfo } from '../../combat/turn';
import { createTurnControls } from './turn-controls';
import type { BattleSettingsActions } from './battle-settings';
import type { TurnActions } from './turn-controls';
import type { EffectEvent } from '../../combat/over-time';
import { cycleMessage, describeApplication, describeTick, impactLabels, survivalMessage } from './effect-labels';
import type { SymbolFaces } from './reels';
import { showChanges, showEscapePenalty, showHpChange, showHpEffect, showNotice, showReward } from './feedback';
import { populateArena, type CombatSprites } from './fighter';
import { playStunCharge, recoverFromStun } from './stun';
import { createReels, symbolFaces } from './reels';
import './style.css';
import { createBattleMenu, type BattleInfo } from './battle-menu';

export type { CombatSprites } from './fighter';

function stunTurns(state: CombatState): number {
  return state.status === 'ongoing' ? state.stunSpinsRemaining : 0;
}

function observeTitle(title: HTMLHeadingElement) {
  function fit() {
    title.style.removeProperty('font-size');
    const available = title.clientWidth;
    const required = title.scrollWidth;
    if (available > 0 && required > available) {
      const size = parseFloat(getComputedStyle(title).fontSize);
      title.style.fontSize = `${Math.floor(size * available / required * 10) / 10}px`;
    }
  }

  const observer = new ResizeObserver(fit);
  observer.observe(title);
  void document.fonts.ready.then(() => {
    if (title.isConnected) fit();
  });
  fit();
  return observer;
}

function logText(effect: SpinEffect, compact: boolean): string {
  const { action, multiplier, xpGain, bldGain, cancelled, impact, reflections } = effect;
  const face = symbolFaces[action];
  if (cancelled) return `${face.code} ×${multiplier} · Отменено`;
  if (effect.cleanse) return '🧼 ' + impactLabels[effect.cleanse.kind].name;
  if (action === 'StunHeal') {
    const gain = effect.shieldChange ? `+${effect.shieldChange} SHLD` : `+${effect.hpChange} HP`;
    return `💉 Подлечиться ×${multiplier} · ${gain}`;
  }
  if (impact) return `${impactLabels[impact.kind].name} ×${impact.stacks}`;
  if (reflections) return `${face.code} ×${multiplier} · 🪞 ×${reflections}`;
  if (compact) {
    const gain = xpGain || bldGain;
    return `${face.code} ×${multiplier}${gain ? ` (+${gain})` : ''}`;
  }
  if (action === 'CASKET') return `Применить гроб ×${multiplier}.`;
  if (xpGain) return `Обдумать тактику ×${multiplier} · +${xpGain} XP.`;
  if (bldGain) return `Собрать кровь ×${multiplier} · +${bldGain} BLD.`;
  return `Выпал ${face.code} ×${multiplier}.`;
}

export function mountCombatView(
  host: HTMLElement,
  initial: CombatState,
  sprites: CombatSprites,
  faces: SymbolFaces,
  actions: TurnActions & BattleSettingsActions & ItemActions & { recoverySound: (shield: boolean) => void },
  info: BattleInfo,
  landscape?: string,
) {
  const screen = document.createElement('section');
  screen.className = 'combat-screen';
  screen.setAttribute('aria-labelledby', 'combat-heading');
  screen.innerHTML = `
    <header class="combat-header">
      <h1 id="combat-heading" tabindex="-1"></h1>
      <p class="combat-result" role="status" aria-atomic="true"></p>
    </header>
    <div class="combat-stage">
      <div class="combat-health"></div>
      <div class="combat-arena"></div>
    </div>
    <div class="combat-machine"></div>
    <section class="combat-journal" aria-labelledby="combat-log-heading">
      <h2 id="combat-log-heading">Журнал боя</h2>
      <ol class="combat-log" role="log" aria-live="polite" aria-relevant="additions"></ol>
      <p class="combat-log-edit" role="status"></p>
      <p class="combat-log-empty">Спинов пока нет</p>
    </section>
    <footer class="combat-player">
      <strong class="combat-player__name"></strong>
      <dl class="combat-player__resources">
        <div><dt>XP</dt><dd data-resource="xp"></dd></div>
        <div><dt>BLD</dt><dd data-resource="bld"></dd></div>
      </dl>
    </footer>`;

  const title = screen.querySelector('h1')!;
  const outcome = screen.querySelector<HTMLElement>('.combat-result')!;
  const log = screen.querySelector('ol')!;
  const editLog = screen.querySelector('.combat-log-edit')!;
  const emptyLog = screen.querySelector<HTMLElement>('.combat-log-empty')!;
  const arena = screen.querySelector<HTMLElement>('.combat-arena')!;
  const { player, opponent, casket } = populateArena(arena, initial, sprites, landscape);
  const controls = createTurnControls(actions);
  const health = screen.querySelector('.combat-health')!;
  const trays = document.createElement('div');
  trays.className = 'effect-trays';
  trays.append(controls.tray, controls.enemyTray);
  health.append(player.hp, trays, opponent.hp);
  title.textContent = `Битва с ${initial.opponent.instrumentalName}`;
  screen.querySelector('.combat-player__name')!.textContent = initial.player.name;
  const xp = screen.querySelector('[data-resource="xp"]')!;
  const bld = screen.querySelector('[data-resource="bld"]')!;

  const reels = createReels(faces);
  const machine = screen.querySelector<HTMLElement>('.combat-machine')!;
  const picker = createItemPicker(actions);
  const spinRow = document.createElement('div');
  spinRow.className = 'spin-row';
  spinRow.append(controls.spin, picker.open);
  machine.append(reels.element, controls.abilities, spinRow, picker.slots, picker.choices, picker.description, picker.hint);
  let picking = false;
  function renderItems(state: CombatState, turn: TurnInfo) {
    const active = turn.phase === 'selectingItem';
    const spent = state.itemUsedInStun && stunTurns(state) > 0;
    picker.open.hidden = !turn.canOpenItems && !spent;
    picker.open.disabled = spent && !turn.canStart;
    picker.setLocked(spent && turn.canStart);
    spinRow.classList.toggle('has-items', !picker.open.hidden);
    reels.element.hidden = controls.abilities.hidden = spinRow.hidden = active;
    picker.slots.hidden = picker.choices.hidden = picker.description.hidden = !active;
    if (active && !picking) picker.show(state.player.inventory);
    if (!active && picking && turn.canOpenItems) picker.open.focus({ preventScroll: true });
    picking = active;
  }
  const menu = createBattleMenu(screen, arena, sprites, info, actions);
  host.replaceChildren(screen);
  const titleObserver = observeTitle(title);
  let debugFeedback: AbortController | undefined;
  title.focus();

  function renderStats(state: CombatState) {
    player.render(state.player);
    opponent.render(state.opponent);
    xp.textContent = String(state.player.xp);
    bld.textContent = String(state.player.bld);
  }

  function appendLog(result: TurnResult, historyLength: number) {
    const entry = document.createElement('li');
    if ('itemId' in result) {
      const { impact } = result;
      const description = result.cancelled ? 'Отменено' : impact
        ? `${impactLabels[impact.kind].name} ×${impact.stacks}` : describeApplication(result.events);
      entry.textContent = ['⚰️ ' + result.name, description].filter(Boolean).join(' · ');
    } else if (result.symbols[0] === 'BLANK') {
      const blank = faces[result.symbols[0]];
      entry.textContent = blank.glyph + ' ' + blank.label;
    }
    const parts = 'itemId' in result ? [] : result.effects.map((effect, index) => {
      const part = document.createElement('span');
      const special = result.applications.find((frame) => frame.group === index);
      part.textContent = special ? `${special.icon} ${special.name}` : logText(effect, result.effects.length > 1);
      const prefix = effect.echoed ? '📣 Эхо · ' : '';
      const bypass = [effect.ignoredDef && 'IgnoreDef', effect.pierced && 'Piercing'] as const;
      const tags = bypass.flatMap(kind => kind ? [impactLabels[kind]] : []);
      part.textContent = prefix + part.textContent + tags.map(tag => ' ' + tag.icon).join('');
      part.title = prefix + (special?.name ?? logText(effect, false)) + tags.map(tag => ' · ' + tag.name).join('');
      const saved = effect.saved ? survivalMessage : describeApplication(
        effect.cleanse ? effect.cleanse.events.filter(e => e.saved) : effect.refreshEvents,
      );
      if (saved) {
        part.append(' · ' + saved);
        part.title += ' · ' + saved;
      }
      if (index) entry.append(' · ');
      entry.append(part);
      return part;
    });
    if (!entry.hasChildNodes() && !result.overTime.length) return { entry, parts };
    if (log.children.length === historyLength) log.firstElementChild?.remove();
    log.append(entry);
    emptyLog.hidden = true;
    return { entry, parts };
  }

  async function showEffect(effect: SpinEffect, signal: AbortSignal) {
    if (effect.cancelled) return showNotice(arena, 'Отменено', 'tick', signal);
    if (effect.action === 'StunHeal') actions.recoverySound(effect.shieldChange > 0);
    if (effect.cleanse) {
      const { icon, name } = impactLabels[effect.cleanse.kind];
      await Promise.all([
        showNotice(arena, icon + ' ' + name, 'ability', signal),
        showChanges(player, opponent, effect.cleanse.events, signal),
        effect.cleanse.target === 'opponent' && recoverFromStun(opponent, signal),
      ]);
      return;
    }
    if (effect.impact) {
      const { icon, name } = impactLabels[effect.impact.kind];
      return showNotice(arena, `${icon} ${name} ×${effect.impact.stacks}`, 'ability', signal);
    }
    if (effect.stunSpins > 0) {
      await playStunCharge(arena, casket, opponent, effect.state.stunSpinsRemaining, signal);
      return;
    }
    const notices = [
      effect.reflections && '🪞 Отражено', effect.ignoredDef && '⛏️ Пробитие',
      effect.pierced && '🔪 Проникновение', effect.saved && survivalMessage,
      describeApplication(effect.refreshEvents),
    ].filter(Boolean);
    await Promise.all([
      notices.length > 0 && showNotice(arena, notices.join(' · '), 'tick', signal),
      showHpEffect(player, opponent, effect, signal),
      showReward(player, effect, signal),
    ]);
  }

  return {
    render(state: CombatState, turn: TurnInfo, penalty: EscapePenalty) {
      debugFeedback?.abort();
      controls.render(turn, state);
      renderItems(state, turn);
      menu.render(state, turn, penalty);
      renderStats(state);
      if (turn.phase === 'applying' || turn.phase === 'usingItem' || turn.phase === 'overTime') return;
      opponent.setStun(stunTurns(state));
      outcome.textContent = state.status === 'victory'
        ? ['Победа', state.victoryXp && `+${state.victoryXp} XP`, state.victoryBld && `+${state.victoryBld} BLD`]
          .filter(Boolean).join(' · ')
        : state.status === 'defeat' ? 'Поражение' : state.status === 'escape' ? 'Побег' : '';
    },
    showRecovery(role: CombatRole, restored: number) {
      debugFeedback = new AbortController();
      void showHpChange(role === 'player' ? player : opponent, restored, debugFeedback.signal);
    },
    showOpeningEvents(events: readonly EffectEvent[]) {
      const saves = events.filter(e => e.saved);
      if (saves.length) {
        editLog.textContent = describeApplication(saves);
        emptyLog.hidden = true;
      }
      if (!events.some(e => e.kind === 'cycle')) return;
      debugFeedback = new AbortController();
      void showNotice(arena, cycleMessage, 'cycle', debugFeedback.signal);
    },
    showEdits(events: readonly EffectEvent[], specialName?: string) {
      debugFeedback = new AbortController();
      if (events.some(e => e.kind === 'cycle')) void showNotice(arena, cycleMessage, 'cycle', debugFeedback.signal);
      if (specialName) {
        void showNotice(arena, specialName, 'ability', debugFeedback.signal);
        editLog.textContent = specialName;
        emptyLog.hidden = true;
      }
      const first = events[0];
      if (first) {
        const verb = specialName ?? (first.kind === 'remove' ? 'Снято' : 'СМП');
        editLog.textContent = verb + ' · ' + events.map(e =>
          [e.effect.name, describeApplication([e])].filter(Boolean).join(' · ')).join(' / ');
        emptyLog.hidden = true;
      }
      void showChanges(player, opponent, events, debugFeedback.signal);
    },
    reset() {
      debugFeedback?.abort();
      opponent.setStun(0);
      menu.reset();
      reels.clear();
      log.replaceChildren();
      editLog.textContent = '';
      emptyLog.hidden = false;
    },
    focusBattle() {
      // The debugger is below the game on small screens. Bring Reroll into reach.
      if (window.matchMedia('(max-width: 899px)').matches) {
        const spinBottom = machine.getBoundingClientRect().bottom - screen.getBoundingClientRect().top;
        if (spinBottom <= window.innerHeight) screen.scrollIntoView({ block: 'start' });
        else machine.scrollIntoView({ block: 'center' });
      }
    },
    roll: reels.roll,
    async rollEscape(...args: Parameters<typeof reels.escape>) {
      // Keep the settings button available to queue a request during escape.
      const panel = screen.closest('.game-workspace')?.querySelector<HTMLElement>('.combat-debugger');
      if (panel) panel.inert = true;
      menu.lockForEscape();
      controls.abilities.inert = true;
      controls.spin.disabled = true;
      picker.open.disabled = true;
      machine.scrollIntoView({ block: 'nearest' });
      try {
        await reels.escape(...args);
      } finally {
        if (panel) panel.inert = false;
        controls.abilities.inert = false;
        picker.open.disabled = false;
      }
    },
    async showEffects(
      history: readonly TurnResult[],
      state: CombatState,
      signal: AbortSignal,
      onEffect: (snapshot: CombatState) => void,
      beginOverTime: () => void,
    ) {
      const result = history[history.length - 1];
      const { entry, parts } = appendLog(result, history.length);
      const playFrames = async (frames: SpinResult['overTime']) => {
        for (const frame of frames) {
          onEffect(frame.state);
          const text = frame.events.map(event => describeTick(event,
            'itemId' in result || !result.applications.some(app => app.name === event.effect.name),
          )).filter(Boolean).join(' · ');
          if (!text) continue;
          const item = document.createElement('span');
          item.className = 'combat-log__active';
          item.textContent = text;
          item.title = frame.events[0].effect.name;
          if (entry.hasChildNodes()) entry.append(' · ');
          entry.append(item);
          await Promise.all([
            showNotice(arena, text, 'tick', signal),
            showChanges(player, opponent, frame.events, signal),
          ]);
          if (signal.aborted) return;
          item.classList.remove('combat-log__active');
        }
      };
      if ('itemId' in result) {
        onEffect(result.state);
        entry.classList.add('combat-log__active');
        const message = result.cancelled ? 'Отменено' : result.name +
          (result.events.some(e => e.reflections) ? ' · 🪞 Отражено' : '');
        await Promise.all([
          showNotice(arena, message, 'ability', signal),
          showChanges(player, opponent, result.events, signal),
        ]);
        if (signal.aborted) return;
        entry.classList.remove('combat-log__active');
      } else {
        const positions: number[] = [];
        let start = 0;
        for (const [index, effect] of result.effects.entries()) {
          if (!effect.echoed) start = result.symbols.indexOf(effect.action, start);
          positions.push(effect.echoed ? positions[index - 1] : start);
          if (!effect.echoed) start += effect.reelCount;
          if (result.applications.some((frame) => frame.group === index)) continue;
          reels.highlight(positions[index], effect.reelCount);
          parts[index].classList.add('combat-log__active');
          if (effect.echoed) await showNotice(arena, '📣 Эхо', 'tick', signal);
          if (signal.aborted) return;
          onEffect(effect.state);
          await showEffect(effect, signal);
          if (signal.aborted) return;
          await playFrames(effect.afterAttack);
          if (signal.aborted) return;
          parts[index].classList.remove('combat-log__active');
        }
        for (const frame of result.applications) {
          const { group, events, icon, message } = frame;
          reels.highlight(positions[group], result.effects[group].reelCount);
          parts[group].classList.add('combat-log__active');
          if (result.effects[group].echoed) await showNotice(arena, '📣 Эхо', 'tick', signal);
          if (signal.aborted) return;
          onEffect(frame.state);
          const description = describeApplication(events);
          if (description) parts[group].append(` · ${description}`);
          const conflict = events.some(e => e.kind === 'cycle');
          const style = conflict ? 'cycle' : result.effects[group].action === 'ENV' ? 'environment' : 'ability';
          await Promise.all([
            showNotice(arena, conflict ? cycleMessage : `${icon} ${message}${events.some(e => e.reflections) ? ' · 🪞 Отражено' : ''}`, style, signal),
            showChanges(player, opponent, events, signal),
          ]);
          if (signal.aborted) return;
          parts[group].classList.remove('combat-log__active');
        }
        reels.highlight(start, 0);
      }
      beginOverTime();
      await playFrames(result.overTime);
      if (signal.aborted) return;
      if (stunTurns(state) > 0) opponent.setStun(state.stunSpinsRemaining);
      else await recoverFromStun(opponent, signal);
    },
    async showEscape(penalty: EscapePenalty, signal: AbortSignal) {
      await recoverFromStun(opponent, signal);
      if (signal.aborted) return;
      await showEscapePenalty(player, opponent, penalty, signal);
    },
    remove() {
      debugFeedback?.abort();
      menu.remove();
      titleObserver.disconnect();
      screen.remove();
    },
  };
}
