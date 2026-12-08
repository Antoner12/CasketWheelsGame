import type Phaser from 'phaser';

export const WIDTH = 800;
export const HEIGHT = 660;
export const INK = '#f4e9d7';
export const MUTED = '#a9a7bc';
export const AMBER = '#ffc279';
export const BLUE = '#8edaff';

export function label(
  scene: Phaser.Scene,
  x: number,
  y: number,
  text: string,
  size = 18,
  color = INK,
  bold = false,
) {
  return scene.add.text(x, y, text, {
    fontFamily: '"Courier New", monospace',
    fontSize: size,
    fontStyle: bold ? 'bold' : 'normal',
    color,
  });
}

export function panel(
  scene: Phaser.Scene,
  x: number,
  y: number,
  width: number,
  height: number,
  fill: number,
  stroke: number,
  corner = 12,
) {
  const graphics = scene.add.graphics({ x, y });
  const points = [
    { x: 0, y: 0 },
    { x: width - corner, y: 0 },
    { x: width, y: corner },
    { x: width, y: height },
    { x: corner, y: height },
    { x: 0, y: height - corner },
  ];
  graphics.fillStyle(fill).fillPoints(points, true);
  graphics.lineStyle(2, stroke).strokePoints(points, true);
  return graphics;
}

export function backdrop(scene: Phaser.Scene, caption: string): void {
  const grid = scene.add.graphics();
  grid.fillStyle(0x333547, 0.6);
  for (let x = 20; x < WIDTH; x += 16) {
    for (let y = 16; y < HEIGHT; y += 16) {
      grid.fillRect(x, y, 1, 1);
    }
  }

  panel(scene, 24, 24, 752, 612, 0x151620, 0x3e3d50, 16);
  scene.add.rectangle(400, 76, 704, 1, 0x3e3d50);
  scene.add.rectangle(54, 51, 8, 8, 0xffc279);
  label(scene, 70, 51, caption, 17, MUTED, true).setOrigin(0, 0.5);
}

export function button(
  scene: Phaser.Scene,
  x: number,
  y: number,
  width: number,
  height: number,
  text: string,
  onPress?: () => void,
) {
  const background = scene.add.rectangle(x, y, width, height).setOrigin(0);
  const title = label(scene, x + width / 2, y + height / 2, text, 25, INK, true).setOrigin(0.5);
  const enabledFill = 0xffc279;
  const disabledFill = 0x1d1e2a;
  let interactive = false;

  function setEnabled(enabled: boolean) {
    interactive = enabled;
    if (enabled) {
      background.setFillStyle(enabledFill).setStrokeStyle(2, 0xffdbac);
      background.setInteractive({ useHandCursor: true });
      title.setColor('#20151b');
    } else {
      background.disableInteractive();
      background.setFillStyle(disabledFill).setStrokeStyle(2, 0x363647);
      title.setColor(MUTED);
    }
  }

  if (onPress) {
    background.on('pointerover', () => background.setFillStyle(0xffd49d));
    background.on('pointerout', () => {
      if (interactive) background.setFillStyle(enabledFill);
    });
    background.on('pointerdown', onPress);
  }

  setEnabled(Boolean(onPress));
  return { setEnabled };
}
