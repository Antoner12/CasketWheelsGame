import { forceSpin } from '../../combat/forced-spin';
import { createButton } from '../button';

export function forceButtons<T extends string>(
  pool: readonly T[], symbol: T, label: string, use: (roll: readonly [T,T,T]) => void,
) {
  return ([1, 2, 3] as const).map(count => {
    const button = createButton({ label: '×' + count, onPress: () => use(forceSpin(pool, symbol, count)) });
    button.setAttribute('aria-label', label + ' ×' + count);
    return button;
  });
}
