import { DEFAULT_SPLIT, type SplitCount } from './split';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type TeamId = 'blue' | 'red' | 'green' | 'yellow';
export type PartId = 'head' | 'torso' | 'armL' | 'armR' | 'legL' | 'legR';
export type LimbId = 'armL' | 'armR' | 'legL' | 'legR';
export type Hand = 'right' | 'left';

/**
 * What a combatant wants to do this tick. Player input and AI both produce this.
 * moveX/moveZ are local: right is +x, forward is +z, length ≤ 1.
 * Facing: forward(yaw) = (sin yaw, 0, cos yaw), right(yaw) = (cos yaw, 0, -sin yaw). Pitch up is positive.
 * switchRight/switchLeft: 0–3 = that slot, -1 = next slot, null = no switch.
 */
export interface Intent {
  moveX: number;
  moveZ: number;
  yaw: number;
  pitch: number;
  jump: boolean;
  dash: boolean;
  useRight: boolean;
  useLeft: boolean;
  switchRight: number | null;
  switchLeft: number | null;
  /** Pellets per shooter volley, for both hands. */
  split: SplitCount;
  /** Grab (or let go of) a wire overhead: one tick per key press. */
  grab: boolean;
  /**
   * The player's only: where the view line (the crosshair's) starts, relative to the eye. With it, attacks aim at
   * what the crosshair is on; without it (AI), they fly along yaw and pitch from the eye.
   */
  viewOffset?: Vec3;
}

export function emptyIntent(): Intent {
  return {
    moveX: 0,
    moveZ: 0,
    yaw: 0,
    pitch: 0,
    jump: false,
    dash: false,
    useRight: false,
    useLeft: false,
    switchRight: null,
    switchLeft: null,
    split: DEFAULT_SPLIT,
    grab: false,
  };
}

export type Order =
  | { kind: 'free' }
  | { kind: 'regroup' }
  | { kind: 'move'; point: Vec3 }
  | { kind: 'focus'; targetId: string };

/** Facing direction; with a pitch, the aim direction (unit length). */
export function forward(yaw: number, pitch = 0): Vec3 {
  const cp = Math.cos(pitch);
  return { x: Math.sin(yaw) * cp, y: Math.sin(pitch), z: Math.cos(yaw) * cp };
}

export function right(yaw: number): Vec3 {
  return { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) };
}
