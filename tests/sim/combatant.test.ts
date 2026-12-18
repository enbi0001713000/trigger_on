import { expect, test } from 'vitest';
import { moveFor } from './helpers';

test('runs at 7 m/s forward along yaw', async () => {
  const { c } = await moveFor(2, { moveZ: 1, yaw: 0 });
  expect(c.feet.z).toBeGreaterThan(13);
  expect(c.feet.z).toBeLessThan(15);
  expect(Math.abs(c.feet.x)).toBeLessThan(0.2);
});

test('dash is 11 m/s', async () => {
  const { c } = await moveFor(2, { moveZ: 1, dash: true });
  expect(c.feet.z).toBeGreaterThan(20.5);
  expect(c.feet.z).toBeLessThan(23.5);
});

test('jump apex is about 6m', async () => {
  const { maxY } = await moveFor(2, { jump: true });
  expect(maxY).toBeGreaterThan(5.5);
  expect(maxY).toBeLessThan(6.5);
});

test('one lost leg slows to 60%', async () => {
  const { c } = await moveFor(2, { moveZ: 1 }, (c) => {
    c.body.limbs.legL.lost = true;
  });
  expect(c.feet.z).toBeGreaterThan(7.4);
  expect(c.feet.z).toBeLessThan(9.4);
});

test('no legs: crawl and no jump', async () => {
  const { c, maxY } = await moveFor(2, { moveZ: 1, jump: true }, (c) => {
    c.body.limbs.legL.lost = true;
    c.body.limbs.legR.lost = true;
  });
  expect(c.feet.z).toBeLessThan(3.2);
  expect(maxY).toBeLessThan(0.2);
});

test('out combatant does not move', async () => {
  const { c } = await moveFor(1, { moveZ: 1 }, (c) => {
    c.body.out = true;
  });
  expect(Math.abs(c.feet.z)).toBeLessThan(0.05);
});

test('falling below the map resets to walkable ground', async () => {
  const { c } = await moveFor(0.1, {}, (c) => c.teleport({ x: 0, y: -30, z: 0 }));
  expect(c.feet.y).toBeGreaterThan(-1);
});
