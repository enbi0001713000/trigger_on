import type { World } from './world';

export const FIXED_DT = 1 / 60;
export const MAX_FRAME_ADVANCE = 0.25;

/**
 * Advances game logic and physics in fixed 1/60s ticks.
 * This is the only place that steps the physics engine.
 */
export class FixedStepper {
  private acc = 0;

  constructor(
    private readonly world: World,
    private readonly tick: (dt: number) => void,
  ) {}

  /** Real-time frame advance; a long frame is capped at MAX_FRAME_ADVANCE. */
  advance(realSeconds: number): number {
    this.acc += Math.min(Math.max(realSeconds, 0), MAX_FRAME_ADVANCE);
    let n = 0;
    while (this.acc >= FIXED_DT - 1e-9) {
      this.acc -= FIXED_DT;
      this.once();
      n++;
    }
    return n;
  }

  /** Runs exactly round(seconds / FIXED_DT) ticks, without the frame cap. */
  advanceSim(seconds: number): number {
    const n = Math.round(seconds / FIXED_DT);
    for (let i = 0; i < n; i++) this.once();
    return n;
  }

  private once(): void {
    this.tick(FIXED_DT);
    this.world.physics._step(FIXED_DT);
  }
}
