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

const idle = [
  { transform: 'scaleY(1)' },
  { transform: 'scaleY(0.97) rotate(1deg)' },
  { transform: 'scaleY(1)' },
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
    {
      line: { text: 'Жила-была девочка у мамы. Однажды она осталась одна. И вдруг по радио передают:' },
      advanceOnClick: true,
    },
    {
      line: { text: '' },
      duration: 1350,
      motions: [{ sprite: 'girl', x: 258, frames: hop, repeats: 5, easing: 'ease-out' }],
    },
    {
      line: {
        speaker: 'Радио',
        text: 'Девочка, девочка, гроб на колёсиках ищет тебя! Прячься.',
        emphasis: 'гроб на колёсиках',
      },
      advanceOnClick: true,
      loop: [{
        duration: 1500,
        motions: [
          { sprite: 'radio', frames: broadcast, repeats: 5 },
          { sprite: 'girl', frames: idle },
        ],
      }],
    },
    {
      line: { text: 'Девочка испугалась.' },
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
      {
        line: { text: 'Тем временем в одном старом склепе на краю города…', centered: true },
        advanceOnClick: true,
      },
      {
        line: { text: '' },
        duration: 1600,
        motions: [
          { sprite: 'hero', x: 144, frames: hop, repeats: 6, easing: 'ease-out' },
          { sprite: 'casket', x: 240, frames: roll, repeats: 7, easing: 'ease-out' },
        ],
      },
      { duration: 800 },
      {
        duration: 760,
        motions: [
          { sprite: 'casket', x: 152, frames: roll, repeats: 4, easing: 'ease-in-out' },
          {
            sprite: 'hero', x: 232, easing: 'ease-in-out',
            frames: [
              { transform: 'translateY(0)' },
              { transform: 'translateY(-56%)', offset: 0.35 },
              { transform: 'translateY(-60%)' },
              { transform: 'translateY(-56%)', offset: 0.65 },
              { transform: 'translateY(0)' },
            ],
          },
        ],
      },
      { motions: [{ sprite: 'casket', flip: false }] },
      {
        line: { text: 'Ваше приключение начинается! Найдите девочку!', centered: true, bold: true },
        loop: [{
          duration: 1800,
          motions: [
            { sprite: 'hero', frames: idle },
            { sprite: 'casket', frames: roll },
          ],
        }],
        actions: [{ label: 'Выйти из склепа' }],
      },
    ],
  };
}

export function intro(session: GameSession) {
  return [apartment, crypt(session)];
}
