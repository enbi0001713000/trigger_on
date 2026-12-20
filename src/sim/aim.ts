import { ballisticPoints, launchPitch } from '../core/ballistics';
import { forward, type Vec3 } from '../core/types';
import type { World } from './world';
import { FIXED_DT } from './stepper';

/** A path gets there when it meets the world no nearer than this short of the target, measured flat. */
const ARRIVE_TOL = 0.75;
/**
 * Paths are checked point to point at the sim's own step, so they fall exactly as the shot will (a coarser step
 * drops faster). Each gap is a raycast, so thin walls are not skipped.
 */
const CHECK_STEP = FIXED_DT;

const flat = (a: Vec3, b: Vec3): number => Math.hypot(b.x - a.x, b.z - a.z);

/** True when a shot launched at `pitch` toward `to` reaches it, within `range` of path, before meeting the world. */
function clearTo(world: World, from: Vec3, to: Vec3, pitch: number, speed: number, gravity: number, range: number): boolean {
  const yaw = Math.atan2(to.x - from.x, to.z - from.z);
  const reach = flat(from, to) - ARRIVE_TOL;
  const pts = ballisticPoints(from, forward(yaw, pitch), speed, gravity, range, CHECK_STEP);
  for (let i = 1; i < pts.length; i++) {
    const hit = world.raycast(pts[i - 1], pts[i]);
    if (hit.hit) return flat(from, hit.point) >= reach;
    if (flat(from, pts[i]) >= reach) return true;
  }
  return false;
}

/**
 * The launch pitch that lands a falling shot from `from` on `to`: the low arc when its path is clear, else the
 * high arc when that one gets there, else the low arc anyway. Out of reach, 45° (the farthest).
 */
export function arcPitch(world: World, from: Vec3, to: Vec3, speed: number, gravity: number, range: number): number {
  const low = launchPitch(from, to, speed, gravity, false);
  if (low === null) return Math.PI / 4;
  if (clearTo(world, from, to, low, speed, gravity, range)) return low;
  const high = launchPitch(from, to, speed, gravity, true);
  if (high !== null && clearTo(world, from, to, high, speed, gravity, range)) return high;
  return low;
}
