import { expect, test } from 'vitest';
import { ballisticPoints, launchPitch } from '../../src/core/ballistics';
import { forward } from '../../src/core/types';

const simulate = (pitch: number, speed: number, g: number, x: number) => {
  // Height at horizontal distance x for a launch from the origin along +z.
  const vz = speed * Math.cos(pitch);
  const vy = speed * Math.sin(pitch);
  const t = x / vz;
  return vy * t - 0.5 * g * t * t;
};

test('launchPitch hits a level point 40 m away, high and low', () => {
  const from = { x: 0, y: 1.6, z: 0 };
  const to = { x: 0, y: 1.6, z: 40 };
  const high = launchPitch(from, to, 35, 20, true)!;
  const low = launchPitch(from, to, 35, 20, false)!;
  expect(high).toBeGreaterThan(low);
  expect(high).toBeGreaterThan(Math.PI / 4);
  expect(Math.abs(simulate(high, 35, 20, 40))).toBeLessThan(0.05);
  expect(Math.abs(simulate(low, 35, 20, 40))).toBeLessThan(0.05);
});

test('launchPitch to a point below and to the side', () => {
  const from = { x: 0, y: 5, z: 0 };
  const to = { x: 18, y: 1, z: 24 };
  const p = launchPitch(from, to, 35, 20, true)!;
  expect(Math.abs(simulate(p, 35, 20, 30) - (to.y - from.y))).toBeLessThan(0.05);
});

test('out of reach gives null', () => {
  expect(launchPitch({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 200 }, 35, 20)).toBeNull();
});

test('ballisticPoints starts at the muzzle, falls, and stops at maxTravel', () => {
  const from = { x: 0, y: 1.6, z: 0 };
  const pts = ballisticPoints(from, forward(0, 0.3), 35, 20, 70);
  expect(pts[0]).toEqual(from);
  let travelled = 0;
  for (let i = 1; i < pts.length; i++) travelled += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y, pts[i].z - pts[i - 1].z);
  expect(travelled).toBeLessThanOrEqual(70 + 35 * 0.05);
  expect(travelled).toBeGreaterThan(68);
  expect(pts[pts.length - 1].y).toBeLessThan(from.y);
});
