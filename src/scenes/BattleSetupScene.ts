import Phaser from 'phaser';
import { sceneKeys } from '../config';
import { PlayerProgress } from '../progression';
import { library } from '../content';
import { defaults, testBattle } from '../encounters/test-battle';
import { mountBattleSetup } from '../ui/battle-setup';
import type { CombatSceneData } from './CombatScene';

export class BattleSetupScene extends Phaser.Scene {
  private readonly sessions = new Map<string, PlayerProgress>();
  private character = defaults.character;
  private casket = defaults.casket;
  private enemy = defaults.enemy;

  constructor() {
    super(sceneKeys.setup);
  }

  create() {
    const host = document.getElementById('scene-ui')!;
    const setup = mountBattleSetup(host, library, this.character, this.enemy, this.casket, {
      progress: id => {
        if (!this.sessions.has(id)) this.sessions.set(id, new PlayerProgress(library));
        return this.sessions.get(id)!;
      },
      back: () => this.scene.start(sceneKeys.debugMenu),
      start: (character, enemy, casket, progress) => {
        this.casket = casket;
        this.character = character;
        this.enemy = enemy;
        const battle = testBattle(library, character, enemy, casket);
        this.scene.start(sceneKeys.combat, {
          progress,
          participants: { ...battle.participants, player: progress.prepare(battle.participants.player) },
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
