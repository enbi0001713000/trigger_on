import { describe, expect, test } from 'vitest';
import { parseLaunchParams } from '../../src/view/params';

describe('parseLaunchParams', () => {
  test('reads seed, autoplay, timeLimit and test', () => {
    expect(parseLaunchParams('?seed=7&autoplay=1&test=1&timeLimit=90')).toEqual({
      seed: 7,
      autoplay: true,
      test: true,
      timeLimit: 90,
      difficulty: null,
    });
  });

  test('picks a random seed when none is given', () => {
    const p = parseLaunchParams('', () => 0.5);
    expect(p.seed).toBe(Math.floor(0.5 * 2 ** 31));
    expect(p).toMatchObject({ autoplay: false, test: false, timeLimit: undefined });
  });

  test('ignores a bad seed and a non-positive timeLimit', () => {
    const p = parseLaunchParams('?seed=abc&timeLimit=-5&autoplay=0', () => 0.25);
    expect(p.seed).toBe(Math.floor(0.25 * 2 ** 31));
    expect(p.timeLimit).toBeUndefined();
    expect(p.autoplay).toBe(false);
  });

  test('reads a difficulty, ignoring unknown ones', () => {
    expect(parseLaunchParams('?difficulty=hard').difficulty).toBe('hard');
    expect(parseLaunchParams('?difficulty=x').difficulty).toBeNull();
    expect(parseLaunchParams('').difficulty).toBeNull();
  });
});
