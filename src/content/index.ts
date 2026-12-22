import { loadLibrary } from './library';

export const library = loadLibrary(import.meta.glob('./*/*.json', { eager: true, import: 'default' }));
