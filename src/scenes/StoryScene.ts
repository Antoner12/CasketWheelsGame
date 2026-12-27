import Phaser from 'phaser';
import { sceneKeys } from '../config';
import type { GameSession } from '../session';
import { mountStory, type StoryChapter } from '../ui/story';

export interface StorySceneData {
  session: GameSession;
  chapters: StoryChapter[];
  nextScene: string;
}

export class StoryScene extends Phaser.Scene {
  constructor() {
    super(sceneKeys.story);
  }

  create({ session, chapters, nextScene }: StorySceneData) {
    const host = document.getElementById('scene-ui')!;
    const story = mountStory(host, chapters, () => {
      this.scene.start(nextScene, nextScene === sceneKeys.mainMenu ? {} : { session });
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, story.remove);
  }
}
