import type { Scene } from '@babylonjs/core/scene.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera.js';
import { forward, right, type Vec3 } from '../core/types';
import { GEARS } from '../data/gears';
import type { Combatant } from '../sim/combatant';
import type { World } from '../sim/world';

export const SHOULDER = { right: 0.6, up: 1.9, back: 3.2 };
export const PITCH_MIN = (-60 * Math.PI) / 180;
export const PITCH_MAX = (70 * Math.PI) / 180;
const SHOULDER_FOV = 0.9;
/** How far in front of a wall the camera stops. */
const WALL_MARGIN = 0.25;
const LOOK_AHEAD = 10;
/** Spectating: the share of the remaining turn taken each frame, and how much of the target's pitch is kept. */
const SPECTATE_EASE = 0.1;
const SPECTATE_PITCH = 0.5;

const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export const clampPitch = (p: number): number => Math.min(PITCH_MAX, Math.max(PITCH_MIN, p));

/** Over-the-shoulder view of one combatant; first person from the eye while scoped. */
export class ShoulderCamera {
  readonly camera: FreeCamera;
  /** Metres from the point above the member's head to the camera; 0 while scoped. */
  distance = 0;

  constructor(
    scene: Scene,
    private readonly world: World,
  ) {
    this.camera = new FreeCamera('shoulder-cam', new Vector3(0, 10, -10), scene);
    this.camera.minZ = 0.1;
    this.camera.maxZ = 400;
    this.camera.fov = SHOULDER_FOV;
    scene.activeCamera = this.camera;
  }

  /** Behind the member's shoulder, or through the scope from its eye. */
  follow(c: Combatant, scoped: boolean): void {
    this.watched = null;
    if (scoped) {
      const dir = forward(c.yaw, clampPitch(c.pitch));
      this.camera.fov = GEARS.sniperRifle.scopeFovRad;
      this.distance = 0;
      this.place(c.eye, dir);
      return;
    }
    this.shoulder(c.feet, c.yaw, c.pitch);
  }

  /** Follows someone else's shoulder, easing toward their facing so AI turns do not jerk the view. */
  spectate(c: Combatant): void {
    const pitch = clampPitch(c.pitch) * SPECTATE_PITCH;
    if (!this.watched || this.watched.id !== c.id) {
      this.watched = { id: c.id, yaw: c.yaw, pitch };
    } else {
      this.watched.yaw += wrapAngle(c.yaw - this.watched.yaw) * SPECTATE_EASE;
      this.watched.pitch += (pitch - this.watched.pitch) * SPECTATE_EASE;
    }
    this.shoulder(c.feet, this.watched.yaw, this.watched.pitch);
  }

  private watched: { id: string; yaw: number; pitch: number } | null = null;

  /**
   * Where the crosshair's line starts relative to `c`'s eye, for the facing given (the player's intent): the
   * shoulder camera's spot, pulled in by walls the same way; zero while scoped, when the camera is at the eye.
   */
  viewOffset(c: Combatant, yaw: number, pitch: number, scoped: boolean): Vec3 {
    if (scoped) return { x: 0, y: 0, z: 0 };
    const { pos } = this.shoulderSpot(c.feet, yaw, pitch);
    const e = c.eye;
    return { x: pos.x - e.x, y: pos.y - e.y, z: pos.z - e.z };
  }

  private shoulder(f: Vec3, yaw: number, rawPitch: number): void {
    const { pos, dir, distance } = this.shoulderSpot(f, yaw, rawPitch);
    this.camera.fov = SHOULDER_FOV;
    this.distance = distance;
    this.place(pos, dir);
  }

  /** The shoulder camera's spot and view direction for a facing, in front of any wall behind. */
  private shoulderSpot(f: Vec3, yaw: number, rawPitch: number): { pos: Vec3; dir: Vec3; distance: number } {
    const dir = forward(yaw, clampPitch(rawPitch));
    const r = right(yaw);
    // The ray starts above the feet, inside the member's own column, so a wall at the side cannot hide it.
    const start = { x: f.x, y: f.y + SHOULDER.up, z: f.z };
    const want = {
      x: start.x + r.x * SHOULDER.right - dir.x * SHOULDER.back,
      y: start.y - dir.y * SHOULDER.back,
      z: start.z + r.z * SHOULDER.right - dir.z * SHOULDER.back,
    };
    let pos: Vec3 = want;
    const hit = this.world.raycast(start, want);
    if (hit.hit) {
      const len = Math.hypot(want.x - start.x, want.y - start.y, want.z - start.z);
      const k = Math.max(0, hit.fraction - WALL_MARGIN / len);
      pos = { x: start.x + (want.x - start.x) * k, y: start.y + (want.y - start.y) * k, z: start.z + (want.z - start.z) * k };
    }
    return { pos, dir, distance: Math.hypot(pos.x - start.x, pos.y - start.y, pos.z - start.z) };
  }

  private place(pos: Vec3, dir: Vec3): void {
    this.camera.position.set(pos.x, pos.y, pos.z);
    this.camera.setTarget(new Vector3(pos.x + dir.x * LOOK_AHEAD, pos.y + dir.y * LOOK_AHEAD, pos.z + dir.z * LOOK_AHEAD));
  }
}
