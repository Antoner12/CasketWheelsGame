import Phaser from 'phaser';
import { createSprites } from '../art';
import { EFFECTS, MAX_HP, SYMBOLS, getOutcome, randomSymbol, resolveRoll } from '../combat';
import type { Health, Outcome, Roll } from '../combat';
import { AMBER, BLUE, INK, MUTED, backdrop, button, label, panel } from '../ui';

const FINAL_MESSAGES: Record<Exclude<Outcome, 'ongoing'>, string> = {
  win: 'Победа · Entity 1 повержен',
  loss: 'Поражение · Гроб повержен',
  draw: 'Ничья · оба бойца повержены',
};

export class DebugCombatScene extends Phaser.Scene {
  static readonly KEY = 'DebugCombatScene';

  private health: Health = { player: MAX_HP, enemy: MAX_HP };
  private spinning = false;
  private reels!: Phaser.GameObjects.Text[];
  private playerHud!: ReturnType<DebugCombatScene['fighter']>;
  private enemyHud!: ReturnType<DebugCombatScene['fighter']>;
  private result!: Phaser.GameObjects.Text;
  private spinButton!: ReturnType<typeof button>;

  constructor() {
    super(DebugCombatScene.KEY);
  }

  create() {
    this.health = { player: MAX_HP, enemy: MAX_HP };
    this.spinning = false;
    createSprites(this);
    backdrop(this, 'ТЕСТОВЫЙ БОЙ');

    this.playerHud = this.fighter(50, 'Гроб', 'coffin', AMBER, 0xffc279);
    this.enemyHud = this.fighter(420, 'Entity 1', 'entity', BLUE, 0x8edaff);
    label(this, 400, 207, 'VS', 19, MUTED, true).setOrigin(0.5);

    panel(this, 50, 329, 700, 271, 0x1e1e2c, 0x494355);
    this.reels = [0, 1, 2].map((index) => {
      const x = 75 + index * 223;
      panel(this, x, 350, 204, 76, 0x12131c, 0x535063, 8);
      return label(this, x + 102, 388, '—', 38, MUTED, true).setOrigin(0.5);
    });

    this.result = label(this, 400, 460, 'Бой начался', 24, INK, true).setOrigin(0.5);
    this.spinButton = button(this, 251, 493, 298, 58, 'SPIN', () => this.spin());
    SYMBOLS.forEach((symbol, index) => {
      const effect = EFFECTS[symbol];
      label(this, 147 + index * 169, 575, `${symbol}  ${effect.label}`, 15, effect.color)
        .setOrigin(0.5);
    });
  }

  private fighter(x: number, name: string, sprite: string, color: string, barColor: number) {
    panel(this, x, 102, 330, 207, 0x1d1d2b, 0x494355);
    label(this, x + 20, 118, name, 25, color, true);
    this.add.ellipse(x + 165, 232, 221, 22, 0x151521);
    this.add.image(x + 165, 198, sprite).setScale(8);

    const hp = label(this, x + 310, 278, '', 18, INK, true).setOrigin(1, 0.5);
    const segments = Array.from({ length: MAX_HP }, (_, index) =>
      this.add.rectangle(x + 20 + index * 20, 278, 16, 11, barColor).setOrigin(0, 0.5),
    );

    function setHealth(value: number) {
      hp.setText(`${value}/${MAX_HP} HP`);
      segments.forEach((segment, index) => segment.setFillStyle(index < value ? barColor : 0x383749));
    }

    setHealth(MAX_HP);
    return { setHealth };
  }

  private spin() {
    if (this.spinning || getOutcome(this.health) !== 'ongoing') return;

    this.spinning = true;
    this.spinButton.setEnabled(false);
    this.result.setText('Барабаны крутятся…').setColor(MUTED);
    const roll: Roll = [randomSymbol(), randomSymbol(), randomSymbol()];

    this.reels.forEach((reel, index) => {
      reel.setText(randomSymbol()).setColor(MUTED);
      const ticker = this.time.addEvent({
        delay: 75,
        loop: true,
        callback: () => reel.setText(randomSymbol()),
      });

      this.time.delayedCall(375 + index * 150, () => {
        ticker.remove();
        const symbol = roll[index];
        reel.setText(symbol).setColor(EFFECTS[symbol].color);
        if (index === this.reels.length - 1) this.finishSpin(roll);
      });
    });
  }

  private finishSpin(roll: Roll) {
    this.health = resolveRoll(this.health, roll);
    this.playerHud.setHealth(this.health.player);
    this.enemyHud.setHealth(this.health.enemy);
    this.spinning = false;

    const outcome = getOutcome(this.health);
    if (outcome === 'ongoing') {
      this.result.setText('Бой продолжается').setColor(INK);
      this.spinButton.setEnabled(true);
    } else {
      this.result.setText(FINAL_MESSAGES[outcome]).setColor(AMBER);
    }
  }
}
