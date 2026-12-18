import { expect, test } from 'vitest';
import { raycastBody, segmentDisc } from '../../src/core/hitGeometry';

const feet = { x: 0, y: 0, z: 10 };

test('ray at chest height hits torso and core', () => {
  const h = raycastBody({ x: 0, y: 1.3, z: 0 }, { x: 0, y: 1.3, z: 20 }, feet, Math.PI);
  expect(h?.part).toBe('torso');
  expect(h?.vitalCore).toBe(true);
});

test('ray at upper chest hits torso but not core', () => {
  expect(raycastBody({ x: 0, y: 1.45, z: 0 }, { x: 0, y: 1.45, z: 20 }, feet, Math.PI)).toMatchObject({ part: 'torso', vitalCore: false });
});

test('ray at head height hits head', () => {
  expect(raycastBody({ x: 0, y: 1.62, z: 0 }, { x: 0, y: 1.62, z: 20 }, feet, Math.PI)?.part).toBe('head');
});

test('side ray at shoulder hits the arm on that side', () => {
  // The target faces +z, so its right arm is on the x = +0.3 side.
  expect(raycastBody({ x: 5, y: 1.2, z: 10 }, { x: -5, y: 1.2, z: 10 }, feet, 0)?.part).toBe('armR');
});

test('ray at knee height hits a leg', () => {
  expect(raycastBody({ x: 0.12, y: 0.5, z: 0 }, { x: 0.12, y: 0.5, z: 20 }, feet, Math.PI)?.part).toMatch(/^leg/);
});

test('ray above the head misses', () => {
  expect(raycastBody({ x: 0, y: 2.2, z: 0 }, { x: 0, y: 2.2, z: 20 }, feet, 0)).toBe(null);
});

test('segment that stops short misses', () => {
  expect(raycastBody({ x: 0, y: 1.3, z: 0 }, { x: 0, y: 1.3, z: 9 }, feet, 0)).toBe(null);
});

test('disc blocks a segment through its face', () => {
  const t = segmentDisc({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 10 }, { x: 0, y: 1, z: 5 }, { x: 0, y: 0, z: -1 }, 1);
  expect(t).toBeCloseTo(0.5);
});

test('disc does not block a segment passing outside its radius', () => {
  expect(segmentDisc({ x: 2, y: 1, z: 0 }, { x: 2, y: 1, z: 10 }, { x: 0, y: 1, z: 5 }, { x: 0, y: 0, z: -1 }, 1)).toBe(null);
});
