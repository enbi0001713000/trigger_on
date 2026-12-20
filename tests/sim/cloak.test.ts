import { expect, test } from 'vitest';
import { duel } from './helpers';

/** B wears a cloak already on (its left hand holds one). */
const cloakB = (t: Awaited<ReturnType<typeof duel>>) => {
  t.B.cloaked = true;
  t.B.cloakHand = 'left';
};

test('presses toggle the cloak, and it drains 4 per second', async () => {
  const t = await duel({ dist: 40, ALeft: ['cloak'] });
  t.run(0.1);
  t.press('left');
  t.run(0.02);
  expect(t.A.cloaked).toBe(true);
  t.run(2);
  expect(t.A.body.gauge).toBeCloseTo(92, 0);
  expect(Math.abs(t.A.body.gauge - 92)).toBeLessThanOrEqual(0.2);
  t.press('left');
  t.run(0.02);
  expect(t.A.cloaked).toBe(false);
  const g = t.A.body.gauge;
  t.run(1);
  expect(t.A.body.gauge).toBe(g);
});

test('the cloak ends below 10 gauge and never drains to 0', async () => {
  const t = await duel({ dist: 40, ALeft: ['cloak'] });
  t.A.body.gauge = 12;
  t.run(0.1);
  t.press('left');
  t.run(0.1);
  expect(t.A.cloaked).toBe(true);
  t.run(2);
  expect(t.A.cloaked).toBe(false);
  expect(t.A.body.gauge).toBeGreaterThanOrEqual(9.9);
});

test('firing an attack gear ends the cloak', async () => {
  const t = await duel({ dist: 40, A: ['straightShot'], ALeft: ['cloak'] });
  t.run(0.1);
  t.press('left');
  t.run(0.1);
  expect(t.A.cloaked).toBe(true);
  t.press('right');
  t.run(0.05);
  expect(t.A.cloaked).toBe(false);
});

test('raising a shield ends the cloak', async () => {
  const t = await duel({ dist: 40, A: ['shield'], ALeft: ['cloak'] });
  t.run(0.1);
  t.press('left');
  t.run(0.1);
  expect(t.A.cloaked).toBe(true);
  t.A.intent.useRight = true;
  t.run(0.1);
  expect(t.A.cloaked).toBe(false);
});

test('switching the cloak hand away or losing the arm ends the cloak', async () => {
  const t = await duel({ dist: 40, ALeft: ['cloak', 'jumpPad'] });
  t.run(0.1);
  t.press('left');
  t.run(0.1);
  expect(t.A.cloaked).toBe(true);
  t.A.intent.switchLeft = 1;
  t.run(0.05);
  t.A.intent.switchLeft = null;
  expect(t.A.cloaked).toBe(false);

  const u = await duel({ dist: 40, ALeft: ['cloak'] });
  u.run(0.1);
  u.press('left');
  u.run(0.1);
  expect(u.A.cloaked).toBe(true);
  u.A.body.limbs.armL.lost = true;
  u.run(0.05);
  expect(u.A.cloaked).toBe(false);
});

test('homing shots do not lock a cloaked target beyond 12 m', async () => {
  const far = await duel({ dist: 20, A: ['homingShot'], BLeft: ['cloak'] });
  cloakB(far);
  far.run(0.1);
  far.aimAt(far.B, 1.3);
  far.press('right');
  far.run(1 / 60);
  expect(far.combat.projectiles.length).toBeGreaterThan(0);
  expect(far.combat.projectiles.every((p) => p.targetId === null)).toBe(true);

  const near = await duel({ dist: 10, A: ['homingShot'], BLeft: ['cloak'] });
  cloakB(near);
  near.run(0.1);
  near.aimAt(near.B, 1.3);
  near.press('right');
  near.run(1 / 60);
  expect(near.combat.projectiles.some((p) => p.targetId === 'red-1')).toBe(true);
});
