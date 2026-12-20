import type { Vec3 } from './types';

/**
 * The flight path of a falling projectile, sampled every `step` seconds, until it has flown `maxTravel` metres
 * of path. The first point is `from`.
 */
export function ballisticPoints(from: Vec3, dir: Vec3, speed: number, gravity: number, maxTravel: number, step = 0.05): Vec3[] {
  const pts: Vec3[] = [{ ...from }];
  let p = { ...from };
  let v = { x: dir.x * speed, y: dir.y * speed, z: dir.z * speed };
  let travelled = 0;
  for (let i = 0; i < 10000 && travelled < maxTravel; i++) {
    v = { x: v.x, y: v.y - gravity * step, z: v.z };
    const next = { x: p.x + v.x * step, y: p.y + v.y * step, z: p.z + v.z * step };
    let d = Math.hypot(next.x - p.x, next.y - p.y, next.z - p.z);
    if (travelled + d > maxTravel) {
      const k = (maxTravel - travelled) / d;
      next.x = p.x + (next.x - p.x) * k;
      next.y = p.y + (next.y - p.y) * k;
      next.z = p.z + (next.z - p.z) * k;
      d = maxTravel - travelled;
    }
    travelled += d;
    pts.push(next);
    p = next;
  }
  return pts;
}

/**
 * The pitch that lands a projectile launched at `speed` from `from` on `to` under `gravity`: the high (lobbing)
 * solution by default, else the low one. Null when `to` is out of reach.
 */
export function launchPitch(from: Vec3, to: Vec3, speed: number, gravity: number, high = true): number | null {
  const x = Math.hypot(to.x - from.x, to.z - from.z);
  const y = to.y - from.y;
  const v2 = speed * speed;
  if (x < 1e-6) return y >= 0 ? Math.PI / 2 : -Math.PI / 2;
  const disc = v2 * v2 - gravity * (gravity * x * x + 2 * y * v2);
  if (disc < 0) return null;
  const root = Math.sqrt(disc);
  return Math.atan((v2 + (high ? root : -root)) / (gravity * x));
}
