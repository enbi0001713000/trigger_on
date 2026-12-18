import type { Rng } from '../core/rng';
import type { Vec3 } from '../core/types';
import type { World } from './world';

/** A street crossing: always open ground, so the search starts on the connected street network. */
const SEARCH_CENTER = { x: 20, y: 0, z: 20 };
const SEARCH_RADIUS = 140;
const TRIES_PER_DISTANCE = 500;
const MAX_RELAXATIONS = 40;

/** Seeded walkable ground points, spread at least `minDist` apart (relaxed by ×0.9 after 500 failed tries). */
export function pickSpawnPoints(world: World, rng: Rng, count: number, minDist: number): Vec3[] {
  world.nav.setRandomSeed(rng.int(1, 0x7fffffff));
  const limit = world.halfSize - 5;
  const pts: Vec3[] = [];
  let dist = minDist;
  let tries = 0;
  let relaxations = 0;
  while (pts.length < count) {
    const r = world.nav.getRandomPointAround(SEARCH_CENTER, SEARCH_RADIUS);
    const p = { x: r.x, y: r.y, z: r.z };
    const inside = Math.abs(p.x) <= limit && Math.abs(p.z) <= limit && p.y < 1;
    if (inside && pts.every((q) => Math.hypot(q.x - p.x, q.z - p.z) >= dist)) pts.push(p);
    if (++tries >= TRIES_PER_DISTANCE) {
      tries = 0;
      dist *= 0.9;
      if (++relaxations > MAX_RELAXATIONS) throw new Error('pickSpawnPoints: no walkable ground found');
    }
  }
  return pts;
}
