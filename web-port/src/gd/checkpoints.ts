/**
 * Practice mode — the green-diamond checkpoint stack, from GD 2.2081 (win).
 *
 * - **Manual** (`PlayLayer::markCheckpoint`, 0x3b7570): refused only while
 *   player 1 is dead; anywhere else, in the air included.
 * - **Delete** (`PlayLayer::removeCheckpoint`, 0x3b7f00): removes the newest
 *   one whenever there is one — it has no "dead" test.
 * - **At most 50** (`storeCheckpoint`, 0x3b74d7-0x3b7559): storing a 51st
 *   drops the oldest.
 * - **Auto-checkpoints** (game variable 0027; `PlayerObject::tryPlaceCheckpoint`,
 *   0x3a32d0, called from the layer's step at 0x238ae1-0x238b5a, player 1 only).
 *   Time is counted on `[0x3e8]`, which a physics step advances by 2
 *   (0x239d14-0x239d26); the gap is 500 of it, or 100 with Quick Checkpoints
 *   (variable 0068, `[0x5fd]`): 250 steps, or 50.
 *   - cube, ball, robot, spider: on a landing (`hitGround` raises `[0x979]`,
 *     0x39c624), if there is no checkpoint yet or the newest is more than the
 *     gap old (0x3a3402-0x3a348c), one is placed right there.
 *   - ship, UFO, wave, swing: every 20th step (0x238b3a-0x238b5a). With nothing
 *     pending, and no checkpoint or the newest older than the gap, the state is
 *     captured but **held back** (`[0x890]`, 0x3a3776); it is stored only once
 *     it is itself older than the gap (0x3a37ce-0x3a37fd) — a spot the player
 *     has already flown on from for two seconds. Dying or changing gamemode
 *     throws the pending one away (`removePendingCheckpoint`, 0x3a3250).
 *
 * A checkpoint stores a **whole `SimState` snapshot**, not a position: restoring
 * only x/y would resume into a world whose colour triggers had already fired and
 * whose breakable blocks were already smashed.
 */

import { cloneSim, restoreSim, type SimState } from "../game/sim.ts";
import type { Gamemode } from "./gamemodes.ts";

/** `[0x3e8]` counts between automatic checkpoints (win 0x3a3476), and with Quick Checkpoints (0x3a347b) */
export const AUTO_GAP = 500;
export const AUTO_GAP_QUICK = 100;
/** `[0x3e8]` goes up by 2 a step (win 0x239d23) */
const TICKS_PER_STEP = 2;
/** a flying mode asks every 20th step (win 0x238b48) */
const FLY_EVERY = 20;
/** `storeCheckpoint` keeps 50 (win 0x3b74dd) */
export const MAX_CHECKPOINTS = 50;

/** modes that land on surfaces, and so key their checkpoints off a landing */
const GROUND_MODES: ReadonlySet<Gamemode> = new Set<Gamemode>([
  "cube", "ball", "robot", "spider",
]);

export interface Checkpoint {
  /** full world snapshot to restore on death */
  snap: SimState;
  /** where the green diamond is drawn */
  x: number;
  y: number;
  /** camera bottom edge at capture, so the view does not jump on respawn */
  camY: number;
  /** true if the player placed this one by hand (Z) */
  manual: boolean;
  /** `[0x3e8]` when it was made */
  tick: number;
}

export class CheckpointStack {
  readonly list: Checkpoint[] = [];
  /** Auto-Checkpoints (game variable 0027) */
  auto = true;
  /** Quick Checkpoints (game variable 0068): a gap of 100 counts instead of 500 */
  quick = false;
  /** a mod-menu bypass of the 50-checkpoint limit */
  unlimited = false;
  /** `[0x3e8]`, advanced by `step`; a checkpoint remembers its value when it was made */
  private tick = 0;
  /** was the player on the ground at the end of last step? */
  private wasGround = false;
  /** the first step only seeds `wasGround`: standing at the start is not a landing */
  private primed = false;
  /** a flying mode's captured-but-not-yet-stored checkpoint */
  private pending: Checkpoint | undefined;
  private flyCount = 0;
  private lastMode: Gamemode | undefined;

  get last(): Checkpoint | undefined {
    return this.list[this.list.length - 1];
  }

  get length(): number {
    return this.list.length;
  }

  clear() {
    this.list.length = 0;
    this.tick = 0;
    this.wasGround = false;
    this.primed = false;
    this.pending = undefined;
    this.flyCount = 0;
    this.lastMode = undefined;
  }

  private make(sim: SimState, camY: number, manual: boolean): Checkpoint {
    return { snap: cloneSim(sim), x: sim.player.x, y: sim.player.y, camY, manual, tick: this.tick };
  }

  private store(cp: Checkpoint) {
    this.list.push(cp);
    if (!this.unlimited && this.list.length > MAX_CHECKPOINTS) this.list.shift();
  }

  /** place one at the player's current position (the `Z` key); nothing while dead */
  place(sim: SimState, camY: number, manual = false): Checkpoint | undefined {
    if (sim.dead) return undefined;
    this.pending = undefined;
    const cp = this.make(sim, camY, manual);
    this.store(cp);
    return cp;
  }

  /** remove the most recent checkpoint (the `X` key) — alive or dead */
  remove(): boolean {
    if (!this.list.length) return false;
    this.list.pop();
    return true;
  }

  /** has the newest checkpoint (or `cp`) aged past the gap? true when there is none */
  private aged(cp: Checkpoint | undefined): boolean {
    return !cp || this.tick - cp.tick > (this.quick ? AUTO_GAP_QUICK : AUTO_GAP);
  }

  /**
   * Called after every physics step in practice mode: counts the step and
   * drops an automatic checkpoint when the gamemode's rule is met.
   */
  step(sim: SimState, camY: number) {
    const p = sim.player;
    this.tick += TICKS_PER_STEP;
    if (!this.auto || sim.dead || p.mode !== this.lastMode) this.pending = undefined;
    this.lastMode = p.mode;
    if (!this.auto || sim.dead) {
      this.wasGround = p.onGround;
      return;
    }
    if (GROUND_MODES.has(p.mode)) {
      const landed = p.onGround && !this.wasGround && this.primed;
      if (landed && this.aged(this.last)) this.store(this.make(sim, camY, false));
    } else if (++this.flyCount >= FLY_EVERY) {
      this.flyCount = 0;
      if (!this.pending && this.aged(this.last)) this.pending = this.make(sim, camY, false);
      if (this.pending && this.aged(this.pending)) {
        this.store(this.pending);
        this.pending = undefined;
      }
    }
    this.wasGround = p.onGround;
    this.primed = true;
  }

  /**
   * Restore the last checkpoint into `sim`. Returns the checkpoint used, or
   * undefined when there is none and the caller should do a full restart.
   *
   * The checkpoint is **kept** — dying repeatedly at one checkpoint must return
   * to it every time, so the snapshot is re-copied rather than consumed.
   */
  restore(sim: SimState): Checkpoint | undefined {
    const cp = this.last;
    if (!cp) return undefined;
    restoreSim(sim, cp.snap);
    // the step counter is part of what a checkpoint restores (`[0x3e8]`), so
    // the gap is measured from the checkpoint again
    this.tick = cp.tick;
    this.pending = undefined;
    this.flyCount = 0;
    this.lastMode = sim.player.mode;
    this.wasGround = sim.player.onGround;
    return cp;
  }
}
