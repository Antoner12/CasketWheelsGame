import { mountRewards } from '../ui/rewards';
import type { TrinketSlot } from '../combat/inventory';
import { bindCommands, commandAvailable } from '../ui/combat/console-command';
import type { CombatRole } from '../combat/entity';
import type { DeferredShields } from '../combat/deferred';
import Phaser from 'phaser';
import { createPlayer } from '../combat/entity';
import { CombatSystem } from '../combat/combat-system';
import type { CombatLocation, CombatOpponentInit, CombatPlayerInit } from '../combat/combat-system';
import { spin } from '../combat/slots';
import type { SpinSymbols } from '../combat/symbols';
import type { TurnRules } from '../combat/turn';
import { library } from '../content';
import { resolveAbility } from '../content/ability';
import { PlayerProgress } from '../progression';
import { createLevelUp } from '../ui/level-up';
import { sceneKeys } from '../config';
import { wait } from '../ui/combat/animation';
import { encounterFaces } from '../ui/combat/reels';
import { mountCombatDebugger } from '../ui/combat/debugger';
import { mountCombatView } from '../ui/combat/view';
import type { CasketInfo } from '../ui/combat/battle-menu';
import type { CombatSprites } from '../ui/combat/view';

export interface CombatSceneData {
  progress?: PlayerProgress;
  shields?: DeferredShields;
  participants: { player: CombatPlayerInit; opponent: CombatOpponentInit };
  location?: CombatLocation;
  rules?: Partial<TurnRules>;
  sprites: CombatSprites;
  casket: CasketInfo;
  landscape?: string;
  debug?: {
    returnScene: string;
    playerHealLabel: string;
  };
}

export class CombatScene extends Phaser.Scene {
  private rewardsEnabled = true;
  private victoryHandled = false;
  private rewards?: ReturnType<typeof mountRewards>;
  private progress!: PlayerProgress;
  private levelUp!: ReturnType<typeof createLevelUp>;
  private encounter!: CombatSceneData;
  private combat!: CombatSystem;
  private view!: ReturnType<typeof mountCombatView>;
  private debuggerPanel?: ReturnType<typeof mountCombatDebugger>;
  private rewind!: () => void;
  private playback: AbortController | null = null;

  constructor() {
    super(sceneKeys.combat);
  }

  init(encounter: CombatSceneData) {
    this.rewardsEnabled = true;
    this.encounter = encounter;
    this.progress = encounter.progress ?? new PlayerProgress(library);
    const { participants, location, rules } = encounter;
    const initial = encounter.progress ? encounter.progress.prepare(createPlayer(participants.player)) : null;
    this.combat = new CombatSystem({ ...participants.player, ...initial }, participants.opponent, location, rules, encounter.shields, this.progress.deferred);
  }

  create() {
    const host = document.getElementById('scene-ui');
    if (!host) throw new Error('Missing combat host');

    const { sprites, landscape, debug } = this.encounter;
    const { player, opponent } = this.encounter.participants;
    const faces = encounterFaces(player.casketAbility, opponent.secondaryAbility, this.encounter.location?.onEnvironmental, player.characterAbility);
    const cast = (id: string, caster: CombatRole, multiplier: 1 | 2 | 3 = 1) => {
      const ability = resolveAbility(library, id, caster);
      if (!ability || ('mechanic' in ability && ability.mechanic === 'stun' && caster !== 'player')) return;
      const events = this.combat.castAbility(ability, multiplier);
      if (!events) return;
      this.renderCombat();
      if ('mechanic' in ability) this.view.showEdits(events, ability.icon + ' ' + ability.name);
      else if (events.length) this.view.showEdits(events);
    };
    const grantResource = (key: 'xp' | 'bld', amount: number) => {
      this.combat.grantResource(key, amount);
      this.renderCombat();
    };
    const force = (symbols: SpinSymbols) => { void this.roll('spin', symbols); };
    const mountDebugger = () => {
      const workspace = host.closest<HTMLElement>('.game-workspace');
      if (!workspace) throw new Error('Missing game workspace');

      return mountCombatDebugger(workspace, this.combat.state, faces, {
        rewardsEnabled: this.rewardsEnabled,
        toggleRewards: enabled => { this.rewardsEnabled = enabled; },
        forceVictory: () => {
          if (!this.playback && this.combat.forceVictory()) this.renderCombat(this.combat.state, true);
        },
        catalog: this.combat.catalog,
        setInventorySlot: (slot, id) => {
          if (!this.combat.setInventorySlot(slot, id)) return;
          this.progress.rememberInventory(this.combat.state.player);
          this.renderCombat();
        },
        playerHealLabel: debug?.playerHealLabel ?? 'Вылечить игрока',
        hasCharacterAbility: !!player.characterAbility,
        exit: () => {
          this.cancelPlayback();
          this.scene.start(debug?.returnScene ?? sceneKeys.mainMenu);
        },
        restart: (keepStats) => {
          this.cancelPlayback();
          if (!keepStats) return this.scene.start(sceneKeys.setup);
          this.combat.restart({ keepStats, deferred: this.progress.deferred });
          this.view.reset();
          this.beginEncounter();
        },
        abilities: [...library.abilities.values()],
        grant: (id, target, stacks) => {
          const ability = resolveAbility(library, id, 'player');
          if (ability && 'mechanic' in ability && this.combat.grantSpecial(ability, target, stacks)) {
            this.renderCombat();
          }
        },
        cast,
        grantResource,
        toggleDebugModifier: (modifier) => {
          if (this.combat.toggleDebugModifier(modifier)) this.renderCombat();
        },
        restore: (role) => {
          const restored = this.combat.restoreHealth(role);
          this.renderCombat();
          if (restored > 0) this.view.showRecovery(role, restored);
        },
        setDebugUnkillable: (role, enabled) => {
          this.combat.setDebugUnkillable(role, enabled);
          this.renderCombat();
        },
        resetLevel: () => {
          this.progress.reset();
          this.combat.resetPlayer(player);
          this.renderCombat();
        },
        editPlayer: (key, value) => {
          this.combat.updatePlayer({ [key]: value });
          this.renderCombat();
        },
        editOpponent: (key, value) => {
          this.combat.updateOpponent({ [key]: value });
          this.renderCombat();
        },
        applyEffect: (definitions) => {
          const events = this.combat.applyEffectSet(definitions);
          this.renderCombat();
          if (events) this.view.showEdits(events);
        },
        removeEffect: (id, role) => {
          const events = this.combat.removeEffect(id, role);
          this.renderCombat();
          if (events) this.view.showEdits(events);
        },
        force,
      });
    };

    this.view = mountCombatView(host, this.combat.state, sprites, faces, {
      catalog: this.combat.catalog,
      openItems: () => { if (!this.playback && this.combat.openItems()) this.renderCombat(); },
      cancelItems: () => { if (this.combat.cancelItems()) this.renderCombat(); },
      useItem: slot => { void this.useItem(slot); },
      recoverySound: shield => {
        if (this.sound instanceof Phaser.Sound.WebAudioSoundManager) {
          playRecoverySound(this.sound, shield);
        }
      },
      spin: () => { void this.roll('spin'); },
      reroll: () => { void this.roll('reroll'); },
      activate: (modifier) => {
        if (this.combat.activate(modifier)) this.renderCombat();
      },
      escape: () => { void this.escape(); },
      mainMenu: () => this.scene.start(sceneKeys.mainMenu),
      canExecute: command => !this.playback && !this.combat.state.player.availableStatPoints
        && commandAvailable(command, this.combat.turn),
      execute: bindCommands({
        cast, grantResource, force,
        toggleDebugger: () => {
          if (this.debuggerPanel) this.debuggerPanel.toggle();
          else this.debuggerPanel = mountDebugger();
          this.renderCombat();
        },
        rewind: () => {
          this.cancelPlayback();
          this.victoryHandled = false;
          this.rewind();
          this.view.reset();
          this.renderCombat();
        },
      }),
    }, {
      casket: this.encounter.casket,
      characterSkill: player.characterAbility?.name,
      casketSkill: player.casketAbility?.name,
      enemySkill: opponent.secondaryAbility?.name,
    }, landscape);

    this.levelUp = createLevelUp(host, library, stat => {
      this.progress.allocate(stat, this.combat);
      this.renderCombat();
    });
    if (debug) this.debuggerPanel = mountDebugger();

    this.beginEncounter();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.cancelPlayback();
      this.rewards?.remove();
      this.rewards = undefined;
      this.debuggerPanel?.remove();
      this.debuggerPanel = undefined;
      this.levelUp.remove();
      this.view.remove();
    });
  }

  private beginEncounter() {
    this.victoryHandled = false;
    const { events, rewind } = this.progress.beginEncounter(this.combat);
    this.rewind = rewind;
    this.renderCombat();
    this.view.showOpeningEvents(events);
  }

  private renderCombat(state = this.combat.state, forceRewards = false) {
    const { turn, escapePenalty } = this.combat;
    this.view.render(state, turn, escapePenalty);
    this.debuggerPanel?.render(state, this.combat.distributionFor(state), turn);
    if (!this.playback && turn.canEditStats) {
      if (state.status === 'victory' && !this.victoryHandled) {
        this.victoryHandled = true;
        this.progress.rememberVictory(state.player);
        if (forceRewards || this.rewardsEnabled) {
          this.startRewards();
          return;
        }
      }
      this.progress.setExperience(state.player.xp);
      this.levelUp.show(state.player, state.status === 'ongoing', state.baseStats.player);
    }
  }

  private startRewards() {
    const session = this.combat.beginRewards();
    if (!session) return;
    const host = document.getElementById('scene-ui')!;
    const combat = host.querySelector<HTMLElement>('.combat-screen')!;
    combat.hidden = true;
    const { sprites, landscape } = this.encounter;
    this.rewards = mountRewards(host, session, {
      opponent: this.combat.state.opponent, sprites, landscape,
      done: () => {
        if (!this.combat.finishRewards(session)) return;
        this.progress.rememberVictory(this.combat.state.player);
        this.rewards?.remove();
        this.rewards = undefined;
        combat.hidden = false;
        this.renderCombat();
      },
    });
  }

  private cancelPlayback() {
    this.playback?.abort();
    this.playback = null;
  }

  private async roll(action: 'spin' | 'reroll', forced?: SpinSymbols) {
    const distribution = this.combat.slotDistribution;
    const symbols = forced ?? spin(distribution);
    const started = action === 'reroll' ? this.combat.reroll(symbols) : this.combat.startSpin(symbols, { forced: !!forced });
    if (!started) return;

    // Mobile browsers may require a user gesture to resume Web Audio.
    if (distribution.mode === 'stun' && this.sound instanceof Phaser.Sound.WebAudioSoundManager
        && this.sound.context.state === 'suspended') {
      void this.sound.context.resume().catch(() => undefined);
    }

    // Replacing a roll synchronously closes its window and cancels its callbacks.
    this.cancelPlayback();
    this.playback = new AbortController();
    const { signal } = this.playback;
    this.renderCombat();
    if (forced) this.view.focusBattle();

    const cycle = distribution.entries.map(({ symbol }) => symbol);
    await this.view.roll(symbols, cycle, signal, this.combat, () => this.renderCombat());
    if (signal.aborted) return;
    if (!this.combat.acceptSpin()) return;
    await this.playTurn(signal);
  }

  private async useItem(slot: TrinketSlot) {
    if (this.playback || !this.combat.useItem(slot)) return;
    this.playback = new AbortController();
    await this.playTurn(this.playback.signal);
  }

  private async playTurn(signal: AbortSignal) {
    await this.view.showEffects(
      this.combat.history, this.combat.state, signal,
      (snapshot) => this.renderCombat(snapshot),
      () => this.combat.beginOverTime(),
    );
    await this.finishTurn(signal);
  }

  private async escape() {
    if (!this.combat.turn.canStart || this.playback) return;
    this.playback = new AbortController();
    const { signal } = this.playback;
    const cycle = this.combat.slotDistribution.entries.map(entry => entry.symbol);
    await this.view.rollEscape(cycle, signal);
    if (signal.aborted) return;
    const penalty = this.combat.escape();
    if (!penalty) {
      this.playback = null;
      this.renderCombat();
      return;
    }
    this.renderCombat();
    await this.view.showEscape(penalty, signal);
    await this.finishTurn(signal);
  }

  private async finishTurn(signal: AbortSignal) {
    if (signal.aborted) return;
    this.combat.completeTurn();
    if (this.combat.state.status === 'ongoing') {
      this.renderCombat();
      await wait(220, signal);
      if (signal.aborted) return;
      this.combat.prepareTurn();
    }
    this.playback = null;
    this.renderCombat();
  }
}

// Short synthesized cues use Phaser's master volume and mute controls.
function playRecoverySound(sound: Phaser.Sound.WebAudioSoundManager, shield: boolean) {
  const { context, destination } = sound;
  if (context.state !== 'running') return;
  const now = context.currentTime;
  const tone = context.createOscillator();
  const gain = context.createGain();
  tone.type = shield ? 'triangle' : 'sine';
  tone.frequency.setValueAtTime(shield ? 1150 : 360, now);
  tone.frequency.exponentialRampToValueAtTime(shield ? 820 : 720, now + 0.13);
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.08, now + 0.009);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
  tone.connect(gain).connect(destination);
  tone.onended = () => { tone.disconnect(); gain.disconnect(); };
  tone.start(now);
  tone.stop(now + 0.27);
}
