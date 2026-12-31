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

interface StoryLine {
  speaker?: string;
  text: string;
  emphasis?: string;
  centered?: boolean;
  bold?: boolean;
}

interface AnimationBeat {
  duration?: number;
  motions?: Motion[];
}

interface StoryStep extends AnimationBeat {
  line?: StoryLine;
  advanceOnClick?: boolean;
  loop?: AnimationBeat[];
  actions?: StoryAction[];
}

export interface StoryChapter {
  title: string;
  background: string;
  fadeIn?: number;
  fadeOut?: number;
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

function showLine(container: HTMLElement, line: StoryLine) {
  container.replaceChildren();
  container.classList.toggle('centered', !!line.centered);
  container.classList.toggle('bold', !!line.bold);
  function strong(text: string) {
    const label = document.createElement('strong');
    label.textContent = text;
    container.append(label);
  }
  if (line.speaker) strong(line.speaker + ': ');
  const { text, emphasis } = line;
  if (emphasis && text.includes(emphasis)) {
    const start = text.indexOf(emphasis);
    container.append(text.slice(0, start));
    strong(emphasis);
    container.append(text.slice(start + emphasis.length));
  } else {
    container.append(text);
  }
}

function waitForClick(screen: HTMLElement, hint: HTMLButtonElement, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    function finish() {
      screen.removeEventListener('click', finish);
      signal.removeEventListener('abort', finish);
      hint.hidden = true;
      resolve();
    }
    hint.hidden = false;
    hint.focus({ preventScroll: true });
    screen.addEventListener('click', finish);
    signal.addEventListener('abort', finish, { once: true });
  });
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
      <div class="story-caption">
        <p class="story-narrative" role="status" aria-atomic="true"></p>
        <button type="button" class="story-hint" hidden>Нажмите, чтобы продолжить</button>
      </div>
      <div class="menu-actions"></div>
    </div>
    <div class="story-curtain" aria-hidden="true"></div>`;
  const heading = screen.querySelector('h1')!;
  const arena = screen.querySelector('.story-arena')!;
  const narrative = screen.querySelector('p')!;
  const hint = screen.querySelector('button')!;
  const curtain = screen.querySelector<HTMLElement>('.story-curtain')!;
  const actions = screen.querySelector<HTMLElement>('.menu-actions')!;
  host.replaceChildren(screen);

  async function fade(opacity: number, duration = 0) {
    if (duration && !reducedMotion()) {
      await playAnimation(curtain, [{ opacity: 1 - opacity }, { opacity }], { duration, easing: 'ease-in-out' }, signal);
    }
    curtain.style.opacity = String(opacity);
  }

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

      async function animate({ duration = 0, motions = [] }: AnimationBeat, stop: AbortSignal) {
        await Promise.all([
          wait(duration, stop),
          ...motions.map(motion => sprites.get(motion.sprite)!.move(motion, duration, stop)),
        ]);
      }

      async function repeat(beats: AnimationBeat[], stop: AbortSignal) {
        while (!stop.aborted) {
          for (const beat of beats) {
            if (stop.aborted) return;
            await animate(beat, stop);
          }
        }
      }

      let loop: AbortController | undefined;
      for (const [index, step] of chapter.steps.entries()) {
        loop?.abort();
        if (step.line) showLine(narrative, step.line);
        if (index === 0) await fade(0, chapter.fadeIn);
        if (signal.aborted) return;
        if (step.duration || step.motions) await animate(step, signal);
        if (signal.aborted) return;
        if (step.loop?.length && !reducedMotion()) {
          loop = new AbortController();
          void repeat(step.loop, AbortSignal.any([signal, loop.signal]));
        }
        if (step.advanceOnClick) {
          await waitForClick(screen, hint, signal);
          if (signal.aborted) return;
        }
        if (step.actions?.length) {
          await choose(actions, step.actions, signal);
          if (signal.aborted) return;
        }
      }
      if (chapter.fadeOut) await fade(1, chapter.fadeOut);
      loop?.abort();
      if (signal.aborted) return;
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
