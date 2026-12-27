import Phaser from 'phaser';
import { sceneKeys } from '../config';
import { library } from '../content';
import { intro } from '../encounters/intro';
import { startingCasket, startingCharacters } from '../session';
import { mountCharacterSelect } from '../ui/character-select';
import type { StorySceneData } from './StoryScene';

export class CharacterSelectScene extends Phaser.Scene {
  constructor() {
    super(sceneKeys.characterSelect);
  }

  create() {
    const host = document.getElementById('scene-ui')!;
    const selection = mountCharacterSelect(host, library, startingCharacters, {
      back: () => this.scene.start(sceneKeys.mainMenu),
      start: (character, name) => {
        const session = { name, character, casket: library.caskets.get(startingCasket)! };
        this.scene.start(sceneKeys.story, {
          session,
          chapters: intro(session),
          nextScene: sceneKeys.mainMenu,
        } satisfies StorySceneData);
      },
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, selection.remove);
  }
}
