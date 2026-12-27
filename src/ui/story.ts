import { createButton } from './button';
import { playAnimation, reducedMotion, wait } from './combat/animation';
import './story.css';

// Coordinates use the bottom centre of the sprite on a 384 × 192 backdrop.
interface Sprite {
  src: string;
  name: string;
  x: number;
  y: number;
  size: number;
  flip?: boolean;
}

interface Motion {
  sprite: string;
  x?: number;
  y?: number;
  flip?: boolean;
  frames?: Keyframe[];
  repeats?: number;
  easing?: string;
}

interface StoryAction {
  label: string;
  onPress?: () => void;
}

interface StoryStep {
  line?: { speaker?: string; text: string };
  duration?: number;
  motions?: Motion[];
  actions?: StoryAction[];
}

export interface StoryChapter {
  title: string;
  background: string;
  sprites: Record<string, Sprite>;
  steps: StoryStep[];
}

function position(x: number, y: number) {
  return { left: x / 384 * 100 + '%', top: y / 192 * 100 + '%' };
}

function createSprite(sprite: Sprite) {
  const image = new Image();
  image.className = 'story-sprite';
  image.alt = sprite.name;
  image.src = sprite.src;
  image.style.width = sprite.size / 384 * 100 + '%';
  image.style.scale = sprite.flip ? '-1 1' : '1';
  Object.assign(image.style, position(sprite.x, sprite.y));
  let { x, y } = sprite;

  async function move(motion: Motion, duration: number, signal: AbortSignal) {
    if (motion.flip !== undefined) image.style.scale = motion.flip ? '-1 1' : '1';
    const from = position(x, y);
    x = motion.x ?? x;
    y = motion.y ?? y;
    const to = position(x, y);
    Object.assign(image.style, to);
    if (!duration || reducedMotion()) return;

    const animations = [];
    if (motion.x !== undefined || motion.y !== undefined) {
      animations.push(playAnimation(image, [from, to], { duration, easing: motion.easing ?? 'linear' }, signal));
    }
    if (motion.frames) {
      const iterations = motion.repeats ?? 1;
      animations.push(playAnimation(image, motion.frames, { duration: duration / iterations, iterations }, signal));
    }
    await Promise.all(animations);
  }

  return { image, move };
}

function choose(container: HTMLElement, actions: StoryAction[], signal: AbortSignal) {
  return new Promise<void>(resolve => {
    function finish() {
      signal.removeEventListener('abort', finish);
      container.replaceChildren();
      resolve();
    }
    signal.addEventListener('abort', finish, { once: true });
    const buttons = actions.map(action => createButton({
      label: action.label,
      style: 'primary',
      onPress() {
        finish();
        action.onPress?.();
      },
    }));
    container.replaceChildren(...buttons);
    buttons[0].focus();
  });
}

export function mountStory(host: HTMLElement, chapters: StoryChapter[], onComplete: () => void) {
  const controller = new AbortController();
  const { signal } = controller;
  const screen = document.createElement('section');
  screen.className = 'menu-screen story-screen';
  screen.innerHTML = `
    <div class="menu-content">
      <header class="combat-header"><h1 tabindex="-1"></h1></header>
      <div class="combat-arena story-arena"></div>
      <p class="story-narrative" role="status" aria-atomic="true"></p>
      <div class="menu-actions"></div>
    </div>`;
  const heading = screen.querySelector('h1')!;
  const arena = screen.querySelector('.story-arena')!;
  const narrative = screen.querySelector('p')!;
  const actions = screen.querySelector<HTMLElement>('.menu-actions')!;
  host.replaceChildren(screen);

  async function play() {
    for (const chapter of chapters) {
      const background = new Image();
      background.src = chapter.background;
      background.alt = '';
      background.className = 'combat-arena__landscape';
      const sprites = new Map(Object.entries(chapter.sprites).map(([id, sprite]) => [id, createSprite(sprite)]));
      const images = [background, ...Array.from(sprites.values(), sprite => sprite.image)];
      await Promise.allSettled(images.map(image => image.decode()));
      if (signal.aborted) return;
      heading.textContent = chapter.title;
      heading.focus();
      arena.replaceChildren(...images);
      narrative.replaceChildren();

      for (const step of chapter.steps) {
        if (step.line) {
          const { speaker, text } = step.line;
          narrative.replaceChildren();
          if (speaker) {
            const label = document.createElement('strong');
            label.textContent = speaker + ': ';
            narrative.append(label);
          }
          narrative.append(text);
        }
        const duration = step.duration ?? 0;
        const motions = step.motions ?? [];
        await Promise.all([
          wait(duration, signal),
          ...motions.map(motion => sprites.get(motion.sprite)!.move(motion, duration, signal)),
        ]);
        if (signal.aborted) return;
        if (step.actions?.length) {
          await choose(actions, step.actions, signal);
          if (signal.aborted) return;
        }
      }
    }
    onComplete();
  }

  void play();
  return {
    remove() {
      controller.abort();
      screen.remove();
    },
  };
}
