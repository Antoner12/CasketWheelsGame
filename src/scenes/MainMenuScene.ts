import { gameTitle, sceneKeys } from '../config';
import { MenuScene } from './MenuScene';

export class MainMenuScene extends MenuScene {
  constructor() {
    super(sceneKeys.mainMenu);
  }

  create() {
    this.showMenu({
      title: gameTitle.firstLine,
      subtitle: gameTitle.secondLine,
      actions: [
        { label: 'Играть' },
        { label: 'Настройки' },
        { label: 'Выйти' },
        {
          label: 'Дебаг',
          icon: 'bug',
          style: 'primary',
          onPress: () => this.scene.start(sceneKeys.debugMenu),
        },
      ],
    });
  }
}
