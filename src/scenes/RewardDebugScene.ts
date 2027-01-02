import Phaser from 'phaser';
import { sceneKeys } from '../config';
import { library } from '../content';
import { defaults, testBattle } from '../encounters/test-battle';
import { credit, RewardSession } from '../rewards/session';
import { createButton } from '../ui/button';
import { populateArena } from '../ui/combat/fighter';
import { mountRewards } from '../ui/rewards';

export class RewardDebugScene extends Phaser.Scene {
  constructor() { super(sceneKeys.rewardDebug); }

  create() {
    const host = document.getElementById('scene-ui')!;
    const setup = document.createElement('section');
    setup.className = 'battle-setup';
    setup.innerHTML = `<h1>Настройка награды</h1>
      <div class="setup-preview"><div class="combat-arena"></div></div>
      <div class="setup-side"></div><div class="setup-actions"></div>`;
    host.replaceChildren(setup);
    function choose(name: string, title: string, cards: ReadonlyMap<string, { Name: string }>, initial: string) {
      const row = document.createElement('label');
      const select = document.createElement('select');
      select.name = name;
      for (const [id, card] of cards) select.add(new Option(card.Name, id));
      select.value = initial;
      select.onchange = preview;
      row.append(title, select);
      setup.querySelector('.setup-side')!.append(row);
      return select;
    }
    const hero = choose('character', 'Персонаж', library.characters, defaults.character);
    const casket = choose('casket', 'Гроб', library.caskets, defaults.casket);
    const enemy = choose('enemy', 'Враг', library.enemies, defaults.enemy);
    const encounter = () => testBattle(library, hero.value, enemy.value, casket.value);
    function preview() {
      const battle = encounter();
      populateArena(setup.querySelector('.combat-arena')!, battle.participants, battle.sprites, battle.landscape);
    }
    preview();

    let rewards: ReturnType<typeof mountRewards> | undefined;
    function back() {
      rewards?.remove();
      rewards = undefined;
      host.append(setup);
      setup.scrollIntoView();
    }
    function start() {
      setup.remove();
      rewards?.remove();
      const { participants: { player, opponent }, sprites, landscape } = encounter();
      const bounty = { xp: opponent.xpBounty, bld: opponent.bldBounty };
      const session = new RewardSession({ ...credit(player, bounty), bounty, catalog: player.catalog });
      rewards = mountRewards(host, session, { opponent, sprites, landscape, done: back, debug: { back, restart: start } });
    }
    setup.querySelector('.setup-actions')!.append(
      createButton({ label: 'Назад', onPress: () => this.scene.start(sceneKeys.debugMenu) }),
      createButton({ label: 'Проверить награды', style: 'primary', onPress: start }),
    );
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => { rewards?.remove(); setup.remove(); });
  }
}
