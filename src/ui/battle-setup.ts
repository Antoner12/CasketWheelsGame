import type { Library } from '../content/library';
import { defaults, testBattle } from '../encounters/test-battle';
import { createButton } from './button';
import { populateArena } from './combat/fighter';
import { signed } from './combat/effect-labels';
import './battle-setup.css';

interface Actions {
  start(character: string, enemy: string, casket: string): void;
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
    </div>
    <div class="setup-side">
      <label>Враг<select name="enemy"></select></label>
      <div class="setup-line setup-enemy"></div>
      <p class="setup-ability"></p>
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

  function update() {
    const battle = testBattle(library, character.value, enemy.value, coffin.value);
    const { player, opponent } = battle.participants;
    const { character: hero, casket } = battle;
    populateArena(arena, battle.participants, battle.sprites, battle.landscape);
    screen.querySelector('.setup-location')!.textContent = battle.place.Name.replaceAll('_', ' ');
    table.replaceChildren();
    for (const values of [
      [hero.Name, hero.STR, hero.DEF, hero.LCK],
      [casket.Name, signed(casket.STR), signed(casket.DEF), signed(casket.LCK)],
      ['Итого', player.str, player.def, player.lck],
    ]) {
      const row = table.insertRow();
      for (const value of values) row.insertCell().textContent = String(value);
    }
    const skill = [player.casketAbility?.name, player.characterAbility?.name].filter(Boolean).join(' · ') || '—';
    screen.querySelector('.setup-player')!.textContent = `HP ${player.maxHp}  ·  ATK ${player.atk}  ·  ${skill}`;
    screen.querySelector('.setup-enemy')!.textContent =
      `HP ${opponent.maxHp}  ·  ATK ${opponent.atk}  ·  DEF ${opponent.def}  ·  LCK ${opponent.lck}`;
    screen.querySelector('.setup-ability')!.textContent = opponent.secondaryAbility?.name ?? 'Без способности';
  }

  screen.querySelector('.setup-actions')!.append(
    createButton({ label: 'Назад', onPress: actions.back }),
    createButton({ label: 'Начать бой', style: 'primary', onPress: () => actions.start(character.value, enemy.value, coffin.value) }),
  );
  update();
  host.replaceChildren(screen);
  screen.querySelector('h1')!.focus();
  return { remove: () => screen.remove() };
}
