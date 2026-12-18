import { expect, test } from 'vitest';
import { AI_SKILLS, DIFFICULTIES, DIFFICULTY_LABEL, parseDifficulty } from '../../src/data/difficulty';

test("hard is M1's AI", () => {
  expect(AI_SKILLS.hard).toMatchObject({
    aimErrorDeg: 4,
    aimSettleFloor: 0.35,
    reactionSec: 0.35,
    spotSec: 0,
    fovDeg: 120,
    viewDistance: 150,
    maxOnPlayer: Infinity,
    hearRange: 80,
    memorySec: 10,
    thinkHz: 10,
  });
});

test('easy and normal follow the spec table', () => {
  expect(AI_SKILLS.easy).toMatchObject({ aimErrorDeg: 9, aimSettleFloor: 0.8, reactionSec: 0.9, spotSec: 0.8, fovDeg: 90, viewDistance: 90, maxOnPlayer: 1 });
  expect(AI_SKILLS.normal).toMatchObject({ aimErrorDeg: 6, aimSettleFloor: 0.6, reactionSec: 0.6, spotSec: 0.4, fovDeg: 110, viewDistance: 120, maxOnPlayer: 2 });
});

test('labels and parsing', () => {
  expect(DIFFICULTIES).toEqual(['easy', 'normal', 'hard']);
  expect(DIFFICULTY_LABEL).toEqual({ easy: 'やさしい', normal: 'ふつう', hard: 'つよい' });
  expect(parseDifficulty('normal')).toBe('normal');
  expect(parseDifficulty('HARD')).toBeNull();
  expect(parseDifficulty(null)).toBeNull();
});
