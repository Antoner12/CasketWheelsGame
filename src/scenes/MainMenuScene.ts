import { gameTitle, sceneKeys } from '../config';
import { MenuScene } from './MenuScene';
import { hasSave } from '../session';

export class MainMenuScene extends MenuScene {
  constructor() {
    super(sceneKeys.mainMenu);
  }

  create() {
    this.showMenu({
      title: gameTitle.firstLine,
      subtitle: gameTitle.secondLine,
      actions: [
        { label: 'Новая игра', style: 'primary', onPress: () => this.scene.start(sceneKeys.characterSelect) },
        { label: 'Продолжить', disabled: !hasSave() },
        { label: 'Настройки' },
        { label: 'Выйти' },
        {
          label: 'Дебаг',
          icon: 'bug',
          onPress: () => this.scene.start(sceneKeys.debugMenu),
        },
      ],
    });
  }
}
