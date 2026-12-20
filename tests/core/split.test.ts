import { expect, test } from 'vitest';
import { SPLITS, blastRadiusFor, nextSplit, pelletDamage, splitPattern } from '../../src/core/split';

test('pellet damage splits the total; a single pellet gets ×1.2', () => {
  expect(SPLITS).toEqual([1, 2, 4, 8]);
  expect(pelletDamage(32, 1)).toBeCloseTo(38.4);
  expect(pelletDamage(32, 2)).toBe(16);
  expect(pelletDamage(32, 4)).toBe(8);
  expect(pelletDamage(32, 8)).toBe(4);
});

test('patterns: 1 is the centre, 2 side by side, 4 is the M1 diamond, 8 is wider than 4', () => {
  const s = 0.01;
  expect(splitPattern(1, s)).toEqual([[0, 0]]);
  expect(splitPattern(2, s)).toEqual([[s / 2, 0], [-s / 2, 0]]);
  expect(splitPattern(4, s)).toEqual([[s, 0], [-s, 0], [0, s], [0, -s]]);
  const eight = splitPattern(8, s);
  expect(eight).toHaveLength(8);
  const widest = (p: [number, number][]) => Math.max(...p.map(([a, b]) => Math.hypot(a, b)));
  expect(widest(eight)).toBeGreaterThan(widest(splitPattern(4, s)));
});

test('blast radius shrinks with the split', () => {
  expect(blastRadiusFor(4, 1)).toBe(4);
  expect(blastRadiusFor(4, 4)).toBe(2);
  expect(blastRadiusFor(4, 8)).toBeCloseTo(4 * Math.sqrt(1 / 8));
});

test('the wheel steps up and down through 1/2/4/8 and stops at the ends', () => {
  expect(nextSplit(4, 1)).toBe(8);
  expect(nextSplit(8, 1)).toBe(8);
  expect(nextSplit(4, -1)).toBe(2);
  expect(nextSplit(2, -1)).toBe(1);
  expect(nextSplit(1, -1)).toBe(1);
});
