import Phaser from 'phaser';
import { registerSW } from 'virtual:pwa-register';
import { HEIGHT, WIDTH } from './ui';
import { MainMenuScene } from './scenes/MainMenuScene';
import { DebugCombatScene } from './scenes/DebugCombatScene';
import './style.css';

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#11121b',
  pixelArt: true,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: WIDTH,
    height: HEIGHT,
  },
  scene: [MainMenuScene, DebugCombatScene],
});

registerSW();
