import Phaser from 'phaser';
import { sceneKeys } from '../config';
import { library } from '../content';
import { defaults, testBattle } from '../encounters/test-battle';
import { mountBattleSetup } from '../ui/battle-setup';
import type { CombatSceneData } from './CombatScene';

export class BattleSetupScene extends Phaser.Scene {
  private character = defaults.character;
  private casket = defaults.casket;
  private enemy = defaults.enemy;

  constructor() {
    super(sceneKeys.setup);
  }

  create() {
    const host = document.getElementById('scene-ui')!;
    const setup = mountBattleSetup(host, library, this.character, this.enemy, this.casket, {
      back: () => this.scene.start(sceneKeys.debugMenu),
      start: (character, enemy, casket) => {
        this.casket = casket;
        this.character = character;
        this.enemy = enemy;
        const battle = testBattle(library, character, enemy, casket);
        this.scene.start(sceneKeys.combat, {
          participants: battle.participants,
          location: battle.location,
          sprites: battle.sprites,
          casket: battle.casket,
          landscape: battle.landscape,
          debug: {
            returnScene: sceneKeys.debugMenu,
            playerHealLabel: 'Вылечить ' + battle.character.Special_Name,
          },
        } satisfies CombatSceneData);
      },
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, setup.remove);
  }
}
