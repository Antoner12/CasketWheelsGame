import type { Card } from './content/library';

export const startingCharacters = ['Scel1', 'Imp1'];
export const startingCasket = 'Old_casket';

export interface GameSession {
  name: string;
  character: Card<'characters'>;
  casket: Card<'caskets'>;
}

export function hasSave(): boolean {
  return false;
}
