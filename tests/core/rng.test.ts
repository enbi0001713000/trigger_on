import { expect, test } from 'vitest';
import { createRng } from '../../src/core/rng';

test('same seed gives same sequence', () => {
  const a = createRng(42), b = createRng(42);
  expect([a.next(), a.next(), a.next()]).toEqual([b.next(), b.next(), b.next()]);
});

test('int stays within bounds', () => {
  const r = createRng(1);
  for (let i = 0; i < 1000; i++) {
    const v = r.int(3, 7);
    expect(v).toBeGreaterThanOrEqual(3);
    expect(v).toBeLessThanOrEqual(7);
  }
});
