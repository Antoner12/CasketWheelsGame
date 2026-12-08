import { sceneKeys } from '../config';
import { MenuScene } from './MenuScene';

export const BATTLE_REQUESTED = 'battle:requested';

export class DebugMenuScene extends MenuScene {
  constructor() {
    super(sceneKeys.debugMenu);
  }

  create() {
    const menu = this.showMenu({
      title: 'Дебаг',
      actions: [
        {
          label: 'Битва',
          onPress: () => {
            this.game.events.emit(BATTLE_REQUESTED);
            menu.setStatus('Боевая сцена пока недоступна.');
          },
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
