import type Phaser from 'phaser';

const coffin = [
  '.....................',
  '...............xxxx..',
  '............xxxaahxx.',
  '.........xxxaaahhhhx.',
  '......xxxaaahhhhaax..',
  '...xxxaahhhhhaaabx...',
  '..xaahhhhhaaaabbbx...',
  '.xahhhhaaaabbbbx.....',
  '..xaabbbbbbxxxkx.....',
  '...xxbbbbxx..xkx.....',
  '.....xxxxkwx..xx.....',
  '.....xwkkwkx.........',
  '......xxxxx..........',
];

const entity = [
  '.....................',
  '.........xxxxx.......',
  '.......xxcccccxx.....',
  '......xcsbbbbbsbx....',
  '.....xcsbbbbbbbbx....',
  '.....xcbbwxbbxwbx....',
  '.....xcbbxxbbxxbx....',
  '....xcsbbbbbbbbbx....',
  '...xcsbbbxbbxbbbbsx..',
  '..xcsbbxxxxxxxxbbsx..',
  '..xsbbx.....x..xbbsx.',
  '.xsbbx..........xbx..',
  '.xxx.............xx..',
];

const palette: Record<string, string> = {
  x: '#16121b',
  a: '#a76546',
  h: '#e3a06a',
  b: '#754334',
  k: '#55475a',
  w: '#f7e9c4',
  c: '#b7ebff',
  s: '#6aceee',
};

export function createSprites(scene: Phaser.Scene): void {
  const sprites = {
    coffin,
    entity,
  };

  for (const [key, pixels] of Object.entries(sprites)) {
    if (scene.textures.exists(key)) continue;
    const texture = scene.textures.createCanvas(key, 21, 13);
    if (!texture) throw new Error(`Could not create texture: ${key}`);

    pixels.forEach((row, y) => {
      [...row].forEach((pixel, x) => {
        if (pixel === '.') return;
        texture.context.fillStyle = pixel === 'b' && key === 'entity' ? '#3c79cb' : palette[pixel];
        texture.context.fillRect(x, y, 1, 1);
      });
    });
    texture.refresh();
  }
}
