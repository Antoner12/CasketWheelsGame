import { equipmentBonuses } from '../combat/inventory';
import { DeferredShields } from '../combat/deferred';
import { canReceiveImpact } from '../combat/impacts';
import type { Passive } from '../combat/combat-system';
import type { Library } from '../content/library';
import { defaults, testBattle } from '../encounters/test-battle';
import { createButton } from './button';
import { populateArena } from './combat/fighter';
import { signed } from './combat/effect-labels';
import type { PlayerProgress } from '../progression';
import type { PlayerEntity } from '../combat/entity';
import { canCast, resolveAbility } from '../content/ability';
import { createLevelUp } from './level-up';
import { deferredRows } from './deferred';
import './battle-setup.css';

function passiveLabel(passive: Passive | undefined, hasAbility: boolean) {
  if (!passive) return '';
  const { ability, count } = passive;
  if ('mechanic' in ability && !canReceiveImpact(ability.mechanic, hasAbility)) return '';
  return ` · Пассивно — ${ability.icon} ${ability.name} ×${count}`;
}

interface Actions {
  progress(id: string): PlayerProgress;
  start(character: string, enemy: string, casket: string, progress: PlayerProgress, shields: DeferredShields): void;
  back(): void;
}

export function mountBattleSetup(host: HTMLElement, library: Library, characterId: string, enemyId: string, casketId: string, actions: Actions) {
  const screen = document.createElement('section');
  screen.className = 'battle-setup';
  screen.innerHTML = `
    <h1 tabindex="-1">Настройка битвы</h1>
    <div class="setup-preview">
      <div class="combat-arena"></div>
      <span class="setup-location"></span>
    </div>
    <div class="setup-side">
      <label>Персонаж<select name="character"></select></label>
      <label>Гроб<select name="casket"></select></label>
      <table>
        <thead><tr><th>Источник</th><th>STR</th><th>DEF</th><th>LCK</th></tr></thead>
        <tbody></tbody>
      </table>
      <div class="setup-line setup-player"></div>
      <div class="setup-level"><span></span></div>
    </div>
    <div class="setup-side">
      <label>Враг<select name="enemy"></select></label>
      <div class="setup-line setup-enemy"></div>
      <p class="setup-ability"></p>
    </div>
    <div class="setup-side setup-queue">
      <h2>Отложенные эффекты</h2>
      <div aria-live="polite" class="setup-pending"></div>
      <details>
        <summary>Библиотека способностей</summary>
        <form>
          <label>Способность<select name="ability"></select></label>
          <label>Применяет<select name="caster"><option value="player">Игрок</option><option value="opponent">Враг</option></select></label>
          <label>Применений<input type="number" min="1" max="999" step="1" value="1" required></label>
          <button class="menu-button" type="submit">Добавить в очередь</button>
        </form>
      </details>
    </div>
    <div class="setup-actions"></div>`;

  function picker(name: string, cards: ReadonlyMap<string, { Name: string }>, selected: string) {
    const select = screen.querySelector<HTMLSelectElement>(`[name="${name}"]`)!;
    for (const [id, card] of cards) {
      const first = name === 'casket' && id === defaults.casket;
      select.add(new Option(card.Name, id), first ? 0 : null);
    }
    select.value = selected;
    select.onchange = update;
    return select;
  }
  const character = picker('character', library.characters, characterId);
  const coffin = picker('casket', library.caskets, casketId);
  const enemy = picker('enemy', library.enemies, enemyId);
  const arena = screen.querySelector<HTMLElement>('.combat-arena')!;
  const table = screen.querySelector('tbody')!;

  const form = screen.querySelector('form')!;
  const ability = form.querySelector<HTMLSelectElement>('[name=ability]')!;
  const caster = form.querySelector<HTMLSelectElement>('[name=caster]')!;
  const count = form.querySelector('input')!;
  for (const card of library.abilities.values()) ability.add(new Option(card.Icon + ' ' + card.Name, card.ID));
  function refreshCaster() {
    const card = library.abilities.get(ability.value)!;
    for (const option of Array.from(caster.options)) {
      option.disabled = !canCast(card, option.value === 'player' ? 'player' : 'opponent');
    }
    const available = Array.from(caster.options).filter(option => !option.disabled);
    if (caster.selectedOptions[0]?.disabled) caster.value = available[0]?.value ?? '';
    caster.disabled = available.length < 2;
    form.querySelector('button')!.disabled = !available.length;
  }
  ability.onchange = refreshCaster;
  refreshCaster();
  const progress = () => actions.progress(character.value);
  const pending = screen.querySelector('.setup-pending')!;
  const shields = new DeferredShields();
  let enemyDef = 0;
  let playerDef = 0;
  character.onchange = () => { shields.restore('player'); update(); };
  enemy.onchange = () => { shields.restore('opponent'); update(); };
  function renderQueue() {
    const queue = progress().deferred;
    const innate = shields.entries(playerDef, enemyDef);
    const rows = deferredRows(queue);
    pending.replaceChildren();
    function append(text: string, removeEffect: () => void) {
      const row = document.createElement('span');
      const remove = createButton({ label: '×', onPress: () => { removeEffect(); renderQueue(); } });
      remove.setAttribute('aria-label', 'Снять эффект ' + text);
      row.append(text, remove);
      pending.append(row);
    }
    for (const { target, name, amount } of innate) {
      const side = target === 'player' ? 'Игрок' : 'Враг';
      append(`${side} · ${name} · ${amount} SHLD`, () => shields.remove(target));
    }
    for (const { key, text } of rows) append(text, () => queue.remove(key));
    if (innate.length || rows.length) pending.append(createButton({
      label: 'Снять все эффекты', onPress: () => {
        for (const { target } of innate) shields.remove(target);
        queue.clear();
        renderQueue();
      },
    }));
    else pending.textContent = 'Нет эффектов';
    if (shields.hasRemoved) pending.append(createButton({
      label: 'Вернуть врожденные щиты', onPress: () => { shields.reset(); renderQueue(); },
    }));
  }
  form.onsubmit = event => {
    event.preventDefault();
    const source = caster.value === 'player' ? 'player' : 'opponent';
    progress().deferred.add(resolveAbility(library, ability.value, source)!, count.valueAsNumber);
    renderQueue();
  };
  let player: PlayerEntity;
  const levelUp = createLevelUp(screen, library, stat => {
    progress().allocate(stat, player);
    update();
  });
  screen.querySelector('.setup-level')!.append(createButton({
    label: 'Начислить 10 опыта', onPress: () => {
      progress().setExperience(Math.min(Number.MAX_SAFE_INTEGER, player.xp + 10));
      update();
    },
  }), createButton({
    label: 'Сбросить уровень', onPress: () => { progress().reset(); update(); },
  }));

  function update() {
    const battle = testBattle(library, character.value, enemy.value, coffin.value);
    const { opponent } = battle.participants;
    enemyDef = opponent.def;
    const equipped = progress().prepare(battle.participants.player);
    player = equipped;
    const gear = equipmentBonuses(equipped.catalog, player.inventory);
    playerDef = player.def + gear.def;
    const { character: hero, casket } = battle;
    populateArena(arena, battle.participants, battle.sprites, battle.landscape);
    screen.querySelector('.setup-location')!.textContent = battle.place.Name.replaceAll('_', ' ');
    table.replaceChildren();
    for (const values of [
      [hero.Name, player.str - casket.STR, player.def - casket.DEF, player.lck - casket.LCK],
      [casket.Name, signed(casket.STR), signed(casket.DEF), signed(casket.LCK)],
      ...(gear.def || gear.lck || gear.atk ? [['Экипировка', '—', signed(gear.def), signed(gear.lck)]] : []),
      ['Итого', player.str, playerDef, player.lck + gear.lck],
    ]) {
      const row = table.insertRow();
      for (const value of values) row.insertCell().textContent = String(value);
    }
    const skill = [equipped.casketAbility?.name, equipped.characterAbility?.name].filter(Boolean).join(' · ') || '—';
    screen.querySelector('.setup-player')!.textContent = `HP ${player.maxHp}  ·  ATK ${player.atk + gear.atk}  ·  ${skill}` + passiveLabel(equipped.passive, !!equipped.characterAbility);
    screen.querySelector('.setup-enemy')!.textContent =
      `HP ${opponent.maxHp}  ·  ATK ${opponent.atk}  ·  DEF ${opponent.def}  ·  LCK ${opponent.lck}  ·  Награда ${opponent.xpBounty} XP и ${opponent.bldBounty} BLD`;
    screen.querySelector('.setup-ability')!.textContent = (opponent.secondaryAbility?.name ?? 'Без способности') + passiveLabel(opponent.passive, !!opponent.secondaryAbility);
    screen.querySelector('.setup-level span')!.textContent = `Ур. ${player.level} · ${player.xp} XP`;
    renderQueue();
    levelUp.show(player, false);
  }

  screen.querySelector('.setup-actions')!.append(
    createButton({ label: 'Назад', onPress: actions.back }),
    createButton({ label: 'Начать бой', style: 'primary', onPress: () => actions.start(character.value, enemy.value, coffin.value, progress(), shields) }),
  );
  host.replaceChildren(screen);
  update();
  screen.querySelector('h1')!.focus();
  return { remove: () => screen.remove() };
}
