import Phaser from 'phaser';
import { mountMenu } from '../ui/menu';
import type { MenuOptions } from '../ui/menu';

export abstract class MenuScene extends Phaser.Scene {
  protected showMenu(options: MenuOptions) {
    const host = document.getElementById('scene-ui');
    if (!host) throw new Error('Missing menu host');

    const menu = mountMenu(host, options);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, menu.remove);
    menu.title.focus();

    return menu;
  }
}
