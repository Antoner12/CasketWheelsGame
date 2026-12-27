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
  fadeIn: 1000,
  fadeOut: 650,
  sprites: {
    radio: { name: 'Радио', src: 'assets/items/Radio.png', size: 48, x: 43, y: 111 },
    girl: { name: 'Девочка', src: 'assets/enemies/LilGirl.png', size: 96, x: 440, y: 176 },
  },
  steps: [
    { line: { text: 'Где-то в России...', centered: true }, advanceOnClick: true },
    {
      line: { text: '' },
      duration: 650,
      motions: [{ sprite: 'girl', x: 258, frames: hop, repeats: 4, easing: 'ease-out' }],
    },
    {
      line: {
        speaker: 'Радио',
        text: 'Девочка, девочка, берегись! Гроб на колесиках ищет тебя. Прячься.',
        emphasis: 'Гроб на колесиках',
      },
      advanceOnClick: true,
      loop: [{ duration: 300, motions: [{ sprite: 'radio', frames: broadcast }] }],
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
      advanceOnClick: true,
      loop: [
        { duration: 500, motions: [run(116, false, 3)] },
        { duration: 670, motions: [run(332, true, 4)] },
        { duration: 540, motions: [run(155, false, 3)] },
        { duration: 380, motions: [run(258, true, 2)] },
      ],
    },
  ],
};

function crypt({ character, name, casket }: GameSession): StoryChapter {
  return {
    title: 'Склеп',
    background: 'assets/locations/Crypt_Intro.png',
    fadeIn: 900,
    sprites: {
      casket: { name: casket.Name, src: 'assets/caskets/' + casket.Sprite, size: 88, x: 430, y: 181, flip: true },
      hero: { name: name + ' · ' + character.Name, src: 'assets/characters/' + character.Sprite, size: 96, x: -56, y: 182 },
    },
    steps: [
      { line: { text: 'В одном старом склепе...', centered: true }, advanceOnClick: true },
      {
        line: { text: '' },
        duration: 900,
        motions: [{ sprite: 'hero', x: 148, frames: hop, repeats: 5, easing: 'ease-out' }],
      },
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
        line: { text: 'Ваше приключение начинается! Найдите девочку!', centered: true, bold: true },
        actions: [{ label: 'Выйти из склепа' }],
      },
    ],
  };
}

export function intro(session: GameSession) {
  return [apartment, crypt(session)];
}
