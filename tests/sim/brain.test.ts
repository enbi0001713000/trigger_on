import { expect, test } from 'vitest';
import { cityDuelAI, cityTeam, dist2D } from './helpers';

test('move order: reaches within 3m of the point in 20s', async () => {
  const t = await cityTeam(1);
  const p = t.walkablePointAtLeast(40);
  t.member.order = { kind: 'move', point: p };
  t.run(20);
  expect(dist2D(t.member.feet, p)).toBeLessThan(3);
}, 120000);

test('engages a visible enemy at 15m and deals damage within 5s', async () => {
  const t = await cityDuelAI(1, 15);
  t.run(5);
  expect(t.enemy.body.gauge).toBeLessThan(t.enemy.body.maxGauge);
}, 120000);

test('starting on a rooftop does not throw and heads to walkable ground', async () => {
  const t = await cityTeam(1);
  t.member.teleport(t.roofTopOfLowBuilding());
  expect(() => t.run(5)).not.toThrow();
  expect(t.member.feet.y).toBeLessThan(1);
}, 120000);

test('regroup brings the team within 6m of the leader in 40s', async () => {
  const t = await cityTeam(1, { scatter: 30 });
  t.members.forEach((m) => (m.order = { kind: 'regroup' }));
  t.run(40);
  for (const m of t.members) expect(dist2D(m.feet, t.leader.feet)).toBeLessThan(6);
}, 120000);
