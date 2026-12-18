import { describe, expect, test } from 'vitest';
import { DIFFICULTY_KEY, loadDifficulty, saveDifficulty } from '../../src/view/settings';

function mapStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

const throwing = {
  getItem: (): string | null => {
    throw new Error('denied');
  },
  setItem: (): void => {
    throw new Error('denied');
  },
};

describe('difficulty setting', () => {
  test('round-trips through the store', () => {
    const s = mapStore();
    saveDifficulty(s, 'normal');
    expect(s.m.get(DIFFICULTY_KEY)).toBe('normal');
    expect(loadDifficulty(s)).toBe('normal');
  });

  test('nothing stored, junk stored, or no store gives null', () => {
    const s = mapStore();
    expect(loadDifficulty(s)).toBeNull();
    s.m.set(DIFFICULTY_KEY, 'impossible');
    expect(loadDifficulty(s)).toBeNull();
    expect(loadDifficulty(null)).toBeNull();
    expect(() => saveDifficulty(null, 'easy')).not.toThrow();
  });

  test('a store that throws gives null and saving does not throw', () => {
    expect(loadDifficulty(throwing)).toBeNull();
    expect(() => saveDifficulty(throwing, 'hard')).not.toThrow();
  });
});
