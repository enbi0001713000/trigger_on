import { expect, test } from 'vitest';
import { createRng } from '../../src/core/rng';
import { planCity } from '../../src/sim/cityMap';
import { pickSpawnPoints } from '../../src/sim/spawn';
import { makeCityWorld } from './helpers';

test('city plan is deterministic by seed', () => {
  expect(planCity(createRng(1))).toEqual(planCity(createRng(1)));
  expect(planCity(createRng(1))).not.toEqual(planCity(createRng(2)));
});

test('buildings stay inside the map and off the streets', () => {
  const { buildings } = planCity(createRng(1));
  expect(buildings.length).toBeGreaterThanOrEqual(40);
  expect(buildings.length).toBeLessThanOrEqual(100);
  for (const b of buildings) {
    expect(Math.abs(b.x) + b.w / 2).toBeLessThanOrEqual(100);
    expect(Math.abs(b.z) + b.d / 2).toBeLessThanOrEqual(100);
    for (const s of [-60, -20, 20, 60]) {
      expect(Math.abs(b.x - s)).toBeGreaterThanOrEqual(6 + b.w / 2 - 1e-6);
      expect(Math.abs(b.z - s)).toBeGreaterThanOrEqual(6 + b.d / 2 - 1e-6);
    }
  }
});

test('about a quarter of buildings are low enough to jump on', () => {
  const { buildings } = planCity(createRng(1));
  const low = buildings.filter((b) => b.h <= 6).length / buildings.length;
  expect(low).toBeGreaterThan(0.1);
  expect(low).toBeLessThan(0.4);
});

test('12 spawn points are walkable, deterministic and at least 25m apart', async () => {
  const world = await makeCityWorld(1);
  const pts = pickSpawnPoints(world, createRng(1), 12, 25);
  expect(pts).toHaveLength(12);
  for (let i = 0; i < 12; i++) {
    const c = world.closestWalkable(pts[i]);
    expect(Math.hypot(c.x - pts[i].x, c.z - pts[i].z)).toBeLessThan(0.5);
    for (let j = i + 1; j < 12; j++) expect(Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z)).toBeGreaterThanOrEqual(25);
  }
  expect(pickSpawnPoints(world, createRng(1), 12, 25)).toEqual(pts);
}, 120000);

test('navmesh reaches street crossings in every corner of the map', async () => {
  const world = await makeCityWorld(1);
  for (const [x, z] of [[-60, -60], [60, -60], [-60, 60], [60, 60]]) {
    const c = world.closestWalkable({ x, y: 0, z });
    expect(Math.hypot(c.x - x, c.z - z)).toBeLessThan(0.5);
  }
}, 120000);
