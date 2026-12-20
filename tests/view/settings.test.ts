import { describe, expect, test } from 'vitest';
import { DIFFICULTY_KEY, PRESETS_KEY, SQUAD_KEY, loadDifficulty, loadPresets, loadSquad, saveDifficulty, savePreset, saveSquad } from '../../src/view/settings';
import { DEFAULT_BLUE } from '../../src/data/teams';
import type { Loadout } from '../../src/core/loadout';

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

const custom: Loadout[] = [
  { right: ['lance', 'arcShot', null, null], left: ['cloak', null, null, null] },
  { right: ['blastShot', null, null, null], left: ['wire', 'shield', null, null] },
  { right: ['heavySniper', null, null, null], left: [null, null, null, null] },
];

describe('squad setting', () => {
  test('a saved squad loads back equal', () => {
    const s = mapStore();
    saveSquad(s, custom);
    expect(s.m.has(SQUAD_KEY)).toBe(true);
    expect(loadSquad(s)).toEqual(custom);
  });

  test('a stored squad with an unknown gear or bad shape loads as null', () => {
    const s = mapStore();
    expect(loadSquad(s)).toBeNull();
    for (const bad of [
      '{"x":1}',
      'not json',
      JSON.stringify(custom.slice(0, 2)),
      JSON.stringify([{ right: ['laser', null, null, null], left: [null, null, null, null] }, custom[1], custom[2]]),
      JSON.stringify([{ right: [null, null, null, null], left: [null, null, null, null] }, custom[1], custom[2]]),
      JSON.stringify([{ right: ['blade', 'blade', null, null], left: [null, null, null, null] }, custom[1], custom[2]]),
      JSON.stringify([null, custom[1], custom[2]]),
    ]) {
      s.m.set(SQUAD_KEY, bad);
      expect(loadSquad(s)).toBeNull();
    }
  });

  test('presets: three slots, empty ones null, a saved one loads back', () => {
    const s = mapStore();
    expect(loadPresets(s)).toEqual([null, null, null]);
    savePreset(s, 1, custom);
    expect(loadPresets(s)).toEqual([null, custom, null]);
    savePreset(s, 0, DEFAULT_BLUE);
    expect(loadPresets(s)).toEqual([DEFAULT_BLUE, custom, null]);
    s.m.set(PRESETS_KEY, '[1,2,3]');
    expect(loadPresets(s)).toEqual([null, null, null]);
  });

  test('blocked storage: load gives null, save does nothing, nothing throws', () => {
    expect(loadSquad(throwing)).toBeNull();
    expect(() => saveSquad(throwing, custom)).not.toThrow();
    expect(loadPresets(throwing)).toEqual([null, null, null]);
    expect(() => savePreset(throwing, 2, custom)).not.toThrow();
    expect(loadSquad(null)).toBeNull();
    expect(loadPresets(null)).toEqual([null, null, null]);
  });
});
