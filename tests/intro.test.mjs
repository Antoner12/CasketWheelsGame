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
      for (const step of chapter.steps) {
        for (const motion of step.motions ?? []) {
          assert.ok(Object.hasOwn(chapter.sprites, motion.sprite), motion.sprite);
        }
      }
    }
  }
  assert.equal(hasSave(), false);
});
