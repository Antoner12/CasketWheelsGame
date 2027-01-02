export const gameTitle = {
  firstLine: 'Гроб',
  secondLine: 'на колёсиках',
};

export const sceneKeys = {
  mainMenu: 'MainMenuScene',
  characterSelect: 'CharacterSelectScene',
  story: 'StoryScene',
  debugMenu: 'DebugMenuScene',
  setup: 'BattleSetupScene',
  combat: 'CombatScene',
  rewardDebug: 'RewardDebugScene',
};

export const lcdPalette = {
  dark: '#17251B',
  'medium-dark': '#40563B',
  'medium-light': '#81965A',
  light: '#C7D59B',
} as const;

// A relative URL in public/ can be shared by both menus.
export const menuBackground: string | null = null;
