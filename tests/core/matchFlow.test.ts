import { expect, test } from 'vitest';
import { DEFAULT_RULES } from '../../src/data/rules';
import { checkEnd } from '../../src/core/matchFlow';

const R = DEFAULT_RULES;
const alive = (b: number, r: number, g: number, y: number) => ({ blue: b, red: r, green: g, yellow: y });

test('ends on time up', () => {
  expect(checkEnd(600, R, alive(1, 1, 0, 0))).toBe('timeUp');
  expect(checkEnd(599.9, R, alive(1, 1, 0, 0))).toBe(null);
});

test('ends when one team remains', () => {
  expect(checkEnd(10, R, alive(0, 2, 0, 0))).toBe('lastTeam');
});

test('simultaneous last outs end with noTeams', () => {
  expect(checkEnd(10, R, alive(0, 0, 0, 0))).toBe('noTeams');
});

test('teams that never existed are ignored', () => {
  expect(checkEnd(10, R, { blue: 1, red: 1 } as any)).toBe(null);
});
