import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { intro } from '../src/encounters/intro.ts';
import { hasSave, startingCasket, startingCharacters } from '../src/session.ts';
import { library } from './library.mjs';

test('each starting character gets their own crypt scene and the starting casket', () => {
  const casket = library.caskets.get(startingCasket);
  const chapters = startingCharacters.map(id => intro({
    character: library.characters.get(id), name: 'Игрок ' + id, casket,
  }));
  for (const [index, story] of chapters.entries()) {
    const id = startingCharacters[index];
    const character = library.characters.get(id);
    const [apartment, crypt] = story;
    assert.equal(crypt.sprites.hero.src, 'assets/characters/' + character.Sprite);
    assert.ok(crypt.sprites.hero.name.includes('Игрок ' + id));
    assert.equal(crypt.sprites.casket.src, 'assets/caskets/CasketDummy.png');
    assert.equal(crypt.steps.at(-1).actions[0].label, 'Выйти из склепа');
    for (const chapter of [apartment, crypt]) {
      for (const path of [chapter.background, ...Object.values(chapter.sprites).map(sprite => sprite.src)]) {
        assert.ok(existsSync(new URL('../public/' + path, import.meta.url)), path);
      }
      for (const step of chapter.steps.flatMap(step => [step, ...(step.loop ?? [])])) {
        for (const motion of step.motions ?? []) {
          assert.ok(Object.hasOwn(chapter.sprites, motion.sprite), motion.sprite);
        }
      }
    }
  }
  assert.equal(hasSave(), false);
});

test('intro waits for three clicks in the apartment and one in the empty crypt', () => {
  const [apartment, crypt] = intro({
    character: library.characters.get('Scel1'), name: 'Костя', casket: library.caskets.get(startingCasket),
  });
  const pauses = apartment.steps.filter(step => step.advanceOnClick);
  assert.deepEqual(pauses.map(step => step.line.speaker ?? step.line.text), ['Где-то в России...', 'Радио', 'Девочка']);
  assert.equal(pauses[1].loop[0].motions[0].sprite, 'radio');
  assert.ok(pauses[2].loop.some(beat => beat.motions.some(motion => motion.sprite === 'girl')));
  assert.ok(apartment.fadeIn && apartment.fadeOut && crypt.fadeIn);
  assert.deepEqual(crypt.steps.filter(step => step.advanceOnClick), [crypt.steps[0]]);
  assert.equal(crypt.steps[0].line.text, 'В одном старом склепе...');
});
