export interface ButtonOptions {
  label: string;
  style?: 'primary' | 'back';
  icon?: 'bug';
  onPress?: () => void;
}

export function createButton(action: ButtonOptions): HTMLButtonElement {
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
