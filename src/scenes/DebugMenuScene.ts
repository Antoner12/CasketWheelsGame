import { sceneKeys } from '../config';
import { MenuScene } from './MenuScene';

export class DebugMenuScene extends MenuScene {
  constructor() {
    super(sceneKeys.debugMenu);
  }

  create() {
    this.showMenu({
      title: 'Дебаг',
      actions: [
        { label: 'Битва', onPress: () => this.scene.start(sceneKeys.setup) },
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
