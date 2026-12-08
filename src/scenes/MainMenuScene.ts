import Phaser from 'phaser';
import { CASKET_SPRITE, ENEMY_SPRITE } from '../art';
import { AMBER, BLUE, backdrop, button, label, panel } from '../ui';
import { DebugCombatScene } from './DebugCombatScene';

export class MainMenuScene extends Phaser.Scene {
  constructor() {
    super('MainMenuScene');
  }

  preload() {
    this.load.image(CASKET_SPRITE, `sprites/${CASKET_SPRITE}.png`);
    this.load.image(ENEMY_SPRITE, `sprites/${ENEMY_SPRITE}.png`);
  }

  create() {
    backdrop(this, 'ГЛАВНОЕ МЕНЮ');

    this.add.text(49, 112, 'ГРОБ\nНА КОЛЁСИКАХ', {
      fontFamily: 'system-ui, sans-serif',
      fontSize: '40px',
      fontStyle: '900',
      lineSpacing: -8,
      color: '#f4e9d7',
    });

    button(this, 50, 247, 305, 62, 'Играть');
    button(this, 50, 325, 305, 62, 'Настройки');
    button(this, 50, 403, 305, 62, 'Выйти');
    button(this, 50, 501, 305, 76, 'Дебаг  →', () => {
      this.scene.start(DebugCombatScene.KEY);
    });

    panel(this, 382, 106, 367, 499, 0x1b1b2a, 0x494355, 16);
    const artwork = this.add.graphics();
    artwork.lineStyle(1, 0x3b374d);
    for (let y = 124; y <= 584; y += 20) {
      artwork.lineBetween(400, y, 731, y);
    }
    for (let x = 401; x <= 731; x += 20) {
      artwork.lineBetween(x, 124, x, 585);
    }

    artwork.fillStyle(0x283149);
    artwork.fillCircle(604, 252, 109);
    artwork.lineStyle(2, 0x45657d);
    artwork.strokeCircle(604, 252, 109);
    artwork.fillStyle(0x3c2a33);
    artwork.fillCircle(531, 438, 110);
    artwork.lineStyle(2, 0x6a4846);
    artwork.strokeCircle(531, 438, 110);

    this.add.image(610, 245, ENEMY_SPRITE).setScale(6);
    this.add.image(530, 423, CASKET_SPRITE).setScale(6);
    label(this, 722, 326, 'ENTITY 1', 17, BLUE, true).setOrigin(1, 0.5);
    label(this, 420, 522, 'ГРОБ', 17, AMBER, true).setOrigin(0, 0.5);
  }
}
