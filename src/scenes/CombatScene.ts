import Phaser from 'phaser';
import { CombatSystem } from '../combat/combat-system';
import type { CombatLocation, CombatOpponentInit } from '../combat/combat-system';
import type { CombatRole, PlayerEntityInit } from '../combat/entity';
import { forceSpin } from '../combat/forced-spin';
import { spin } from '../combat/slots';
import type { SlotSymbol, SpinMultiplier } from '../combat/symbols';
import { sceneKeys } from '../config';
import { mountCombatDebugger } from '../ui/combat/debugger';
import { mountCombatView } from '../ui/combat/view';

export interface CombatSceneData {
  participants: { player: PlayerEntityInit; opponent: CombatOpponentInit };
  location?: CombatLocation;
  portraits: Record<CombatRole, string>;
  landscape?: string;
  debug?: {
    returnScene: string;
    playerHealLabel: string;
  };
}

interface ForcedTurn {
  readonly symbol: SlotSymbol;
  readonly multiplier: SpinMultiplier;
}

export class CombatScene extends Phaser.Scene {
  private encounter!: CombatSceneData;
  private combat!: CombatSystem;
  private view!: ReturnType<typeof mountCombatView>;
  private debuggerPanel?: ReturnType<typeof mountCombatDebugger>;
  private turn: AbortController | null = null;

  constructor() {
    super(sceneKeys.combat);
  }

  init(encounter: CombatSceneData) {
    this.encounter = encounter;
    this.combat = new CombatSystem(encounter.participants.player, encounter.participants.opponent, encounter.location);
  }

  create() {
    const host = document.getElementById('scene-ui');
    if (!host) throw new Error('Missing combat host');

    const { portraits, landscape, debug } = this.encounter;
    this.view = mountCombatView(host, this.combat.state, portraits, () => { void this.runTurn(); }, landscape);

    if (debug) {
      const workspace = host.closest<HTMLElement>('.game-workspace');
      if (!workspace) throw new Error('Missing game workspace');

      this.debuggerPanel = mountCombatDebugger(workspace, this.combat.state, {
        playerHealLabel: debug.playerHealLabel,
        exit: () => {
          this.cancelTurn();
          this.scene.start(debug.returnScene);
        },
        restart: (keepStats) => this.restartBattle(keepStats),
        restore: (role) => {
          if (this.turn) return;
          this.combat.restoreHealth(role);
          this.renderCombat();
        },
        editPlayer: (key, value) => {
          if (this.turn) return;
          this.combat.updatePlayer({ [key]: value });
          this.renderCombat();
        },
        editOpponent: (key, value) => {
          if (this.turn) return;
          this.combat.updateOpponent({ [key]: value });
          this.renderCombat();
        },
        force: (symbol, multiplier) => { void this.runTurn({ symbol, multiplier }); },
      });
    }

    this.renderCombat();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.cancelTurn();
      this.debuggerPanel?.remove();
      this.debuggerPanel = undefined;
      this.view.remove();
    });
  }

  private renderCombat() {
    const state = this.combat.state;
    const busy = this.turn !== null;
    this.view.render(state, busy);
    this.view.setBusy(busy, state);
    this.debuggerPanel?.render(state, this.combat.slotDistribution, busy);
  }

  private cancelTurn() {
    const turn = this.turn;
    this.turn = null;
    turn?.abort();
  }

  private restartBattle(keepStats: boolean) {
    this.cancelTurn();
    this.combat.restart({ keepStats });
    this.view.clearReels();
    this.view.updateLog(this.combat.history);
    this.renderCombat();
  }

  private async runTurn(forced?: ForcedTurn) {
    if (this.turn || this.combat.state.status !== 'ongoing') return;

    const distribution = this.combat.slotDistribution;
    const cycle = distribution.entries.map(({ symbol }) => symbol);
    if (forced && !cycle.includes(forced.symbol)) return;

    const turn = new AbortController();
    this.turn = turn;
    this.renderCombat();

    try {
      const symbols = forced ? forceSpin(cycle, forced.symbol, forced.multiplier) : spin(distribution);
      await this.view.roll(symbols, cycle, turn.signal);
      if (turn.signal.aborted) return;

      const result = this.combat.applySpin(symbols);
      if (!result) return;

      this.view.markMatches(result.multiplier);
      this.view.updateLog(this.combat.history);
      this.renderCombat();
      await this.view.showEffect(result, this.combat.state, turn.signal);
    } finally {
      if (this.turn === turn) {
        this.turn = null;
        this.renderCombat();
      }
    }
  }
}
