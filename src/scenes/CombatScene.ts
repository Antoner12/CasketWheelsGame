import Phaser from 'phaser';
import { CombatSystem } from '../combat/combat-system';
import type { CombatEntityInit, CombatRole } from '../combat/entity';
import { spin } from '../combat/slots';
import { sceneKeys } from '../config';
import { mountCombatView } from '../ui/combat/view';

export interface CombatSceneData {
  participants: Record<CombatRole, CombatEntityInit>;
  portraits: Record<CombatRole, string>;
  debug?: {
    returnScene: string;
    playerHealLabel: string;
  };
}

export class CombatScene extends Phaser.Scene {
  private encounter!: CombatSceneData;
  private combat!: CombatSystem;
  private view!: ReturnType<typeof mountCombatView>;
  private turn: AbortController | null = null;

  constructor() {
    super(sceneKeys.combat);
  }

  init(encounter: CombatSceneData) {
    this.encounter = encounter;
    this.combat = new CombatSystem(encounter.participants.player, encounter.participants.opponent);
  }

  create() {
    const host = document.getElementById('scene-ui');
    if (!host) throw new Error('Missing combat host');

    const { portraits, debug } = this.encounter;
    this.view = mountCombatView(host, this.combat.state, portraits, () => { void this.runTurn(); }, debug && {
      playerHealLabel: debug.playerHealLabel,
      exit: () => {
        this.cancelTurn();
        this.scene.start(debug.returnScene);
      },
      restart: () => this.restartBattle(),
      restore: (role) => {
        if (this.turn) return;
        this.combat.restoreHealth(role);
        this.view.render(this.combat.state);
      },
    });

    this.view.render(this.combat.state);
    this.view.setBusy(false, this.combat.state);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.cancelTurn();
      this.view.remove();
    });
  }

  private cancelTurn() {
    const turn = this.turn;
    this.turn = null;
    turn?.abort();
  }

  private restartBattle() {
    this.cancelTurn();
    this.combat.restart();
    this.view.clearReels();
    this.view.render(this.combat.state);
    this.view.updateLog(this.combat.history);
    this.view.setBusy(false, this.combat.state);
  }

  private async runTurn() {
    if (this.turn || this.combat.state.status !== 'ongoing') return;

    const turn = new AbortController();
    this.turn = turn;
    this.view.setBusy(true, this.combat.state);

    try {
      const symbols = spin();
      await this.view.roll(symbols, turn.signal);
      if (turn.signal.aborted) return;

      const result = this.combat.applySpin(symbols);
      if (!result) return;

      this.view.markMatches(result.multiplier);
      this.view.render(this.combat.state);
      this.view.updateLog(this.combat.history);
      await this.view.showEffect(result, turn.signal);
    } finally {
      if (this.turn === turn) {
        this.turn = null;
        this.view.setBusy(false, this.combat.state);
      }
    }
  }
}
