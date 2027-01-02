import { RewardDebugScene } from './scenes/RewardDebugScene';
import Phaser from 'phaser';
import { registerSW } from 'virtual:pwa-register';
import { lcdPalette, menuBackground } from './config';
import { BattleSetupScene } from './scenes/BattleSetupScene';
import { CombatScene } from './scenes/CombatScene';
import { DebugMenuScene } from './scenes/DebugMenuScene';
import { MainMenuScene } from './scenes/MainMenuScene';
import { CharacterSelectScene } from './scenes/CharacterSelectScene';
import { StoryScene } from './scenes/StoryScene';
import './style.css';

const rootStyle = document.documentElement.style;
for (const [name, color] of Object.entries(lcdPalette)) {
  rootStyle.setProperty(`--lcd-${name}`, color);
}
if (menuBackground) {
  const url = new URL(menuBackground, document.baseURI);
  rootStyle.setProperty('--menu-background', `url("${url.href}")`);
}

const themeColor = document.createElement('meta');
themeColor.name = 'theme-color';
themeColor.content = lcdPalette.dark;
document.head.append(themeColor);

const canvasHost = document.getElementById('game-canvas');
if (!canvasHost) throw new Error('Missing canvas host');

new Phaser.Game({
  type: Phaser.AUTO,
  parent: canvasHost,
  backgroundColor: lcdPalette.light,
  scale: { mode: Phaser.Scale.RESIZE },
  scene: [MainMenuScene, CharacterSelectScene, StoryScene, DebugMenuScene, BattleSetupScene, CombatScene, RewardDebugScene],
  callbacks: {
    postBoot(game) {
      // The shell can resize when browser chrome or menu content changes.
      const observer = new ResizeObserver(() => {
        game.scale.getParentBounds();
        game.scale.refresh();
      });
      observer.observe(canvasHost);
      game.events.once(Phaser.Core.Events.DESTROY, () => observer.disconnect());
    },
  },
});

registerSW();
