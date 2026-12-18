import { expect, test } from 'vitest';
import { makeMatch } from './helpers';

test('an all-AI match on seed 1 finishes consistently', async () => {
  const m = await makeMatch({ seed: 1 });
  let outs = 0;
  let credited = 0;
  m.on((e) => {
    if (e.type === 'out') {
      outs++;
      if (e.credited) credited++;
    }
  });
  while (!m.result && m.time < 601) m.stepper.advanceSim(1);
  expect(m.result).not.toBeNull();
  expect(outs).toBeGreaterThanOrEqual(3);
  const total = m.score.table().reduce((s, r) => s + r.total, 0);
  expect(total).toBe(credited + (m.result!.survivalTeam ? 2 : 0));
  for (const c of m.combatants.filter((c) => !c.isOut)) {
    expect(Math.abs(c.feet.x)).toBeLessThanOrEqual(100);
    expect(Math.abs(c.feet.z)).toBeLessThanOrEqual(100);
    expect(c.feet.y).toBeGreaterThan(-5);
    expect(Number.isFinite(c.feet.x)).toBe(true);
  }
}, 600000);
