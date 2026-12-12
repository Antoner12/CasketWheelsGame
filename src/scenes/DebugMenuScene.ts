import { sceneKeys } from '../config';
import { dummyEnemy } from '../encounters/enemies/dummy';
import { testCombatants, testLocation } from '../encounters/test-battle';
import type { CombatSceneData } from './CombatScene';
import { MenuScene } from './MenuScene';

export class DebugMenuScene extends MenuScene {
  constructor() {
    super(sceneKeys.debugMenu);
  }

  create() {
    this.showMenu({
      title: 'Дебаг',
      actions: [
        {
          label: 'Битва',
          onPress: () => this.scene.start(sceneKeys.combat, {
            participants: testCombatants,
            location: testLocation,
            landscape: 'sprites/debug_landscape.png',
            sprites: {
              player: 'sprites/Player_Sceleton.png',
              casket: 'sprites/CasketDummy.png',
              opponent: dummyEnemy.portrait,
            },
            debug: {
              returnScene: sceneKeys.debugMenu,
              playerHealLabel: 'Вылечить Скелета',
            },
          } satisfies CombatSceneData),
        },
        { label: 'Магазин' },
        { label: 'Лагерь' },
        {
          label: 'Назад',
          style: 'back',
          onPress: () => this.scene.start(sceneKeys.mainMenu),
        },
      ],
    });
  }
}
