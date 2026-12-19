import { expect, test } from 'vitest';
import { duel } from './helpers';

test('a standard round takes about 0.25 s to cross 100 m', async () => {
  const t = await duel({ dist: 100, A: ['sniperRifle'] });
  t.aimAt(t.B, 1.62);
  t.press('right');
  t.run(0.15);
  expect(t.B.body.out).toBe(false); // still in flight
  t.run(0.2);
  expect(t.B.body.outCause).toBe('vital');
});

test('a fast round crosses 100 m in about 0.1 s; a head hit is not an out and costs 70', async () => {
  const t = await duel({ dist: 100, A: ['fastSniper'] });
  t.aimAt(t.B, 1.62);
  t.press('right');
  t.run(0.05);
  expect(t.B.body.gauge).toBe(t.B.body.maxGauge); // half way there
  t.run(0.1);
  expect(t.B.body.out).toBe(false);
  expect(t.B.body.gauge).toBeCloseTo(30, 5);
});

test('heavy rifle: hold 1 s, release: a head hit through a raised shield is a vital out', async () => {
  const t = await duel({ dist: 60, A: ['heavySniper'], B: [null], BLeft: ['shield'] });
  t.B.intent.useLeft = true;
  t.faceEachOther();
  t.aimAt(t.B, 1.62);
  t.A.intent.useRight = true;
  t.run(1.0);
  t.A.intent.useRight = false;
  t.run(0.4);
  expect(t.B.body.outCause).toBe('vital');
  expect(t.B.body.gauge).toBe(t.B.body.maxGauge); // the shield took nothing
});

test('heavy rifle released at 0.3 s does half damage (45) on the torso', async () => {
  const t = await duel({ dist: 60, A: ['heavySniper'] });
  t.aimAt(t.B, 1.05);
  t.A.intent.useRight = true;
  t.run(0.3);
  t.A.intent.useRight = false;
  t.run(0.4);
  expect(t.B.body.out).toBe(false);
  expect(t.B.body.maxGauge - t.B.body.gauge).toBeCloseTo(45, 5);
});

test('chargeOf rises while held and is 0 after release', async () => {
  const t = await duel({ dist: 60, A: ['heavySniper'] });
  t.aimAt(t.B, 1.05);
  expect(t.combat.chargeOf(t.A, 'right', 0)).toBe(0);
  t.A.intent.useRight = true;
  t.run(0.25);
  const now = 0.25;
  const a = t.combat.chargeOf(t.A, 'right', now);
  expect(a).toBeGreaterThan(0.15);
  expect(a).toBeLessThan(0.35);
  t.run(1.5);
  expect(t.combat.chargeOf(t.A, 'right', now + 1.5)).toBe(1); // capped
  t.A.intent.useRight = false;
  t.run(0.05);
  expect(t.combat.chargeOf(t.A, 'right', now + 1.55)).toBe(0);
});
