import { version } from '../../package.json';
import { createButton } from './button';
import type { ButtonOptions } from './button';

export interface MenuOptions {
  title: string;
  subtitle?: string;
  actions: readonly ButtonOptions[];
}

export function mountMenu(host: HTMLElement, options: MenuOptions) {
  const screen = document.createElement('section');
  screen.className = 'menu-screen';
  screen.setAttribute('aria-labelledby', 'menu-heading');

  const content = document.createElement('div');
  content.className = 'menu-content';

  const title = document.createElement('h1');
  title.className = 'menu-heading';
  title.id = 'menu-heading';
  title.tabIndex = -1;
  title.textContent = options.title;

  if (options.subtitle) {
    const subtitle = document.createElement('span');
    subtitle.className = 'menu-heading__subtitle';
    subtitle.textContent = options.subtitle;
    title.append(' ', subtitle);
  }

  const nav = document.createElement('nav');
  nav.className = 'menu-actions';
  nav.setAttribute('aria-labelledby', title.id);
  nav.append(...options.actions.map(createButton));

  const footer = document.createElement('footer');
  footer.className = 'menu-footer';
  const build = document.createElement('span');
  build.className = 'menu-version';
  build.textContent = `v${version}`;
  footer.append(build);

  content.append(title, nav);
  screen.append(content, footer);
  host.replaceChildren(screen);

  return {
    title,
    remove() {
      screen.remove();
    },
  };
}
