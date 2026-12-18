import { expect, test } from 'vitest';
import { DEFAULT_RULES } from '../../src/data/rules';
import { ScoreBook } from '../../src/core/scoring';
import type { TeamId } from '../../src/core/types';

const R = DEFAULT_RULES;
const teams: TeamId[] = ['blue', 'red', 'green', 'yellow'];

test('out credits the last damaging team', () => {
  const s = new ScoreBook(teams, R);
  s.recordDamage('b1', 'blue', 'red', 1);
  s.recordDamage('b1', 'blue', 'green', 2);
  expect(s.recordOut('b1', 'blue', 'gauge', 3)).toBe('green');
  expect(s.table().find((r) => r.team === 'green')!.kills).toBe(1);
});

test('credit has no time limit for gauge or vital outs', () => {
  const s = new ScoreBook(teams, R);
  s.recordDamage('b1', 'blue', 'red', 1);
  expect(s.recordOut('b1', 'blue', 'gauge', 300)).toBe('red');
});

test('self bailout credits only within 15s', () => {
  const s = new ScoreBook(teams, R);
  s.recordDamage('b1', 'blue', 'red', 10);
  expect(s.recordOut('b1', 'blue', 'self', 24.9)).toBe('red');
  const t = new ScoreBook(teams, R);
  t.recordDamage('b1', 'blue', 'red', 10);
  expect(t.recordOut('b1', 'blue', 'self', 25.1)).toBe(null);
});

test('same-team damage is ignored', () => {
  const s = new ScoreBook(teams, R);
  s.recordDamage('b1', 'blue', 'blue', 1);
  expect(s.recordOut('b1', 'blue', 'gauge', 2)).toBe(null);
});

test('out with no damager gives no point', () => {
  const s = new ScoreBook(teams, R);
  expect(s.recordOut('b1', 'blue', 'gauge', 2)).toBe(null);
});

test('survival bonus only when exactly one team remains', () => {
  const s = new ScoreBook(teams, R);
  expect(s.awardSurvival(['red', 'blue'])).toBe(null);
  expect(s.awardSurvival([])).toBe(null);
  expect(s.awardSurvival(['red'])).toBe('red');
  expect(s.table()[0]).toEqual({ team: 'red', kills: 0, survival: 2, total: 2 });
});
