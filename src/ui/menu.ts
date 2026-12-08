import { version } from '../../package.json';

interface MenuAction {
  label: string;
  style?: 'primary' | 'back';
  icon?: 'bug';
  onPress?: () => void;
}

export interface MenuOptions {
  title: string;
  subtitle?: string;
  actions: readonly MenuAction[];
}

function createMenuButton(action: MenuAction): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'menu-button';
  if (action.style) button.classList.add(`menu-button--${action.style}`);

  if (action.icon === 'bug') {
    const icon = document.createElement('span');
    icon.className = 'bug-icon';
    icon.setAttribute('aria-hidden', 'true');
    button.append(icon);
  }
  button.append(action.label);

  if (action.onPress) button.addEventListener('click', action.onPress);
  return button;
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
  nav.append(...options.actions.map(createMenuButton));

  const footer = document.createElement('footer');
  footer.className = 'menu-footer';
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  const build = document.createElement('span');
  build.className = 'menu-version';
  build.textContent = `v${version}`;
  footer.append(status, build);

  content.append(title, nav);
  screen.append(content, footer);
  host.replaceChildren(screen);

  return {
    title,
    setStatus(message: string) {
      status.textContent = message;
    },
    remove() {
      screen.remove();
    },
  };
}
