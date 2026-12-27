import type { GameSession } from '../session';
import type { StoryChapter } from '../ui/story';

const broadcast = [
  { transform: 'rotate(0) scaleY(1)' },
  { transform: 'rotate(-3deg) scaleY(1.09)' },
  { transform: 'rotate(0) scaleY(1)' },
  { transform: 'rotate(3deg) scaleY(1.05)' },
  { transform: 'rotate(0) scaleY(1)' },
];

const hop = [
  { transform: 'translateY(0)' },
  { transform: 'translateY(-8%) rotate(3deg)' },
  { transform: 'translateY(-11%) rotate(4deg)' },
  { transform: 'translateY(-8%) rotate(2deg)' },
  { transform: 'translateY(0)' },
];

const roll = [
  { transform: 'rotate(0)' },
  { transform: 'rotate(2deg)' },
  { transform: 'rotate(0)' },
];

function run(x: number, flip: boolean, repeats: number) {
  return { sprite: 'girl', x, flip, frames: hop, repeats, easing: 'ease-in-out' };
}

const apartment: StoryChapter = {
  title: 'Квартира',
  background: 'assets/locations/Apartment_Intro.png',
  sprites: {
    radio: { name: 'Радио', src: 'assets/items/Radio.png', size: 48, x: 43, y: 111 },
    girl: { name: 'Девочка', src: 'assets/enemies/LilGirl.png', size: 96, x: 258, y: 176 },
  },
  steps: [
    { duration: 300 },
    {
      line: { speaker: 'Радио', text: 'Девочка, девочка, берегись! Гроб на Колесиках ищет тебя. Прячься.' },
      duration: 4000,
      motions: [{ sprite: 'radio', frames: broadcast, repeats: 14 }],
    },
    {
      line: { speaker: 'Девочка', text: 'кричит' },
      duration: 320,
      motions: [{
        sprite: 'girl',
        frames: [
          { transform: 'translateY(0)' },
          { transform: 'translateY(-26%) rotate(-9deg)' },
          { transform: 'translateY(-25%) rotate(8deg)' },
          { transform: 'translateY(0)' },
        ],
      }],
    },
    { duration: 500, motions: [run(116, false, 3)] },
    { duration: 670, motions: [run(332, true, 4)] },
    { duration: 540, motions: [run(155, false, 3)] },
  ],
};

function crypt({ character, name, casket }: GameSession): StoryChapter {
  return {
    title: 'Склеп',
    background: 'assets/locations/Crypt_Intro.png',
    sprites: {
      casket: { name: casket.Name, src: 'assets/caskets/' + casket.Sprite, size: 88, x: 430, y: 181, flip: true },
      hero: { name: name + ' · ' + character.Name, src: 'assets/characters/' + character.Sprite, size: 96, x: -48, y: 182 },
    },
    steps: [
      { duration: 420 },
      { duration: 900, motions: [{ sprite: 'hero', x: 148, frames: hop, repeats: 5, easing: 'ease-out' }] },
      { duration: 760, motions: [{ sprite: 'casket', x: 232, frames: roll, repeats: 5, easing: 'ease-out' }] },
      { duration: 320 },
      { duration: 580, motions: [{ sprite: 'casket', x: 44, frames: roll, repeats: 4, easing: 'ease-in-out' }] },
      {
        duration: 320,
        motions: [
          { sprite: 'casket', flip: false },
          { sprite: 'hero', x: 116, frames: hop, repeats: 2 },
        ],
      },
      {
        line: { text: 'Ваше приключение начинается! Найдите девочку!' },
        actions: [{ label: 'Выйти из склепа' }],
      },
    ],
  };
}

export function intro(session: GameSession) {
  return [apartment, crypt(session)];
}
