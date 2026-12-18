import { expect, test } from 'vitest';
import { FixedStepper } from '../../src/sim/stepper';
import { makeTestWorld, v } from './helpers';

test('navmesh path goes around the box', async () => {
  const world = await makeTestWorld();
  const path = world.nav.computePath(v(0, 0, 0), v(20, 0, 0));
  expect(path.length).toBeGreaterThan(2);
  expect(path.at(-1)!.x).toBeCloseTo(20, 0);
});

test('raycast hits the box and misses open air', async () => {
  const world = await makeTestWorld();
  expect(world.raycast(v(0, 2, 0), v(20, 2, 0)).hit).toBe(true);
  expect(world.raycast(v(0, 2, 0), v(0, 2, 20)).hit).toBe(false);
});

test('stepper caps a long frame at MAX_FRAME_ADVANCE', async () => {
  const world = await makeTestWorld();
  let ticks = 0;
  const s = new FixedStepper(world, () => ticks++);
  expect(s.advance(10)).toBe(15);
  expect(s.advance(3 / 60)).toBe(3);
  expect(ticks).toBe(18);
  expect(s.advanceSim(2)).toBe(120);
});

test('closestWalkable finds the ground from far below, away from the origin', async () => {
  const world = await makeTestWorld();
  const c = world.closestWalkable({ x: 30, y: -30, z: 30 });
  expect(c.x).toBeCloseTo(30, 0);
  expect(c.z).toBeCloseTo(30, 0);
  expect(Math.abs(c.y)).toBeLessThan(0.5);
});
