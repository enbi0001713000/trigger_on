import { expect, test } from 'vitest';
import { duel } from './helpers';

const T = 120000;

test('lance at 4 m: a chest-core thrust is a vital out; at 4.6 m nothing', async () => {
  const t = await duel({ dist: 4, A: ['lance'] });
  t.aimAt(t.B, 1.3);
  t.press('right');
  t.run(0.3);
  expect(t.B.body.outCause).toBe('vital');
  const far = await duel({ dist: 4.6, A: ['lance'] });
  far.aimAt(far.B, 1.3);
  far.press('right');
  far.run(0.3);
  expect(far.B.body.gauge).toBe(far.B.body.maxGauge);
}, T);

test('the lance thrust is narrow: a target 25° off the aim at 3 m is not hit', async () => {
  const t = await duel({ dist: 3, A: ['lance'] });
  t.aimAt(t.B, 1.3);
  t.A.intent.yaw += (25 * Math.PI) / 180;
  t.press('right');
  t.run(0.3);
  expect(t.B.body.gauge).toBe(t.B.body.maxGauge);
}, T);

test('after a thrust the lancer runs at 40% for 0.6 s', async () => {
  const t = await duel({ dist: 30, A: ['lance'] });
  t.A.intent.yaw = Math.PI; // away from B
  t.run(0.3);
  const z0 = t.A.feet.z;
  t.A.intent.moveZ = 1;
  t.run(0.5);
  const normal = Math.abs(t.A.feet.z - z0);
  t.A.intent.moveZ = 0;
  t.run(0.5);
  t.press('right');
  t.run(0.02);
  const z1 = t.A.feet.z;
  t.A.intent.moveZ = 1;
  t.run(0.5);
  const slowed = Math.abs(t.A.feet.z - z1);
  expect(slowed).toBeLessThan(0.45 * normal + 0.15);
  t.A.intent.moveZ = 0;
  t.run(0.3);
  const z2 = t.A.feet.z;
  t.A.intent.moveZ = 1;
  t.run(0.5);
  expect(Math.abs(t.A.feet.z - z2)).toBeGreaterThan(0.9 * normal);
}, T);

test('dagger: a short press slashes for 30, and a head slash is not an out', async () => {
  const t = await duel({ dist: 1.5, A: ['throwDagger'] });
  t.aimAt(t.B, 1.05);
  t.press('right');
  t.run(0.4);
  expect(t.B.body.maxGauge - t.B.body.gauge).toBe(30);
  const h = await duel({ dist: 1.5, A: ['throwDagger'] });
  h.aimAt(h.B, 1.75);
  h.press('right');
  h.run(0.4);
  expect(h.B.isOut).toBe(false);
  expect(h.B.body.maxGauge - h.B.body.gauge).toBe(60);
}, T);

test('dagger: hold 0.4 s and release throws; hits at 20 m for 25 and costs 3', async () => {
  const t = await duel({ dist: 20, A: ['throwDagger'] });
  t.aimAt(t.B, 1.3);
  t.A.intent.useRight = true;
  t.run(0.4);
  expect(t.combat.projectiles).toHaveLength(0);
  t.A.intent.useRight = false;
  t.run(0.02);
  expect(t.combat.projectiles).toHaveLength(1);
  expect(t.combat.projectiles[0].gear).toBe('throwDagger');
  t.run(0.6);
  expect(t.B.body.maxGauge - t.B.body.gauge).toBe(25);
  expect(t.A.body.maxGauge - t.A.body.gauge).toBe(3);
}, T);

test('two throws empty the stock; one dagger is back after 3 s', async () => {
  const t = await duel({ dist: 30, A: ['throwDagger'] });
  t.A.intent.yaw = Math.PI;
  const throwOnce = () => {
    t.A.intent.useRight = true;
    t.run(0.35);
    t.A.intent.useRight = false;
    t.run(0.05);
  };
  expect(t.combat.daggersReady(t.A, 'right', 0)).toBe(2);
  throwOnce();
  const first = t.combat.projectiles.length;
  throwOnce();
  expect(t.combat.daggersReady(t.A, 'right', 0.8)).toBe(0);
  const spent = t.A.body.maxGauge - t.A.body.gauge;
  throwOnce(); // nothing left to throw
  expect(t.A.body.maxGauge - t.A.body.gauge).toBe(spent);
  expect(first).toBe(1);
  // The first was thrown at about 0.35 s.
  expect(t.combat.daggersReady(t.A, 'right', 3.4)).toBe(1);
}, T);

test('a thrown dagger falls: aimed level at a 38 m target\u2019s head it hits lower', async () => {
  const t = await duel({ dist: 38, A: ['throwDagger'] });
  let part: string | null = null;
  t.combat['hooks'].onDamage = (e: { hit: { part: string } }) => (part = e.hit.part);
  t.aimAt(t.B, 1.72);
  t.A.intent.useRight = true;
  t.run(0.4);
  t.A.intent.useRight = false;
  t.run(1.2);
  expect(part).not.toBeNull();
  expect(part).not.toBe('head');
}, T);

test('a throw records thrownAt for that hand only; a slash leaves it', async () => {
  const t = await duel({ dist: 30, A: ['throwDagger'] });
  t.A.intent.yaw = Math.PI;
  expect(t.A.thrownAt.right).toBe(-Infinity);
  t.press('right');
  t.run(0.4);
  expect(t.A.thrownAt.right).toBe(-Infinity);
  t.A.intent.useRight = true;
  t.run(0.4);
  t.A.intent.useRight = false;
  const releaseAt = t.now();
  t.run(0.05);
  expect(t.combat.projectiles).toHaveLength(1);
  expect(t.A.thrownAt.right).toBeCloseTo(releaseAt, 1);
  expect(t.A.thrownAt.left).toBe(-Infinity);
}, T);

test('throwArmed is false with no dagger left, before 0.3 s, and after a switch away', async () => {
  const t = await duel({ dist: 30, A: ['throwDagger', 'blade'] });
  t.A.intent.yaw = Math.PI;
  t.A.intent.useRight = true;
  t.run(0.2);
  expect(t.combat.throwArmed(t.A, 'right', t.now())).toBe(false);
  t.run(0.15);
  expect(t.combat.throwArmed(t.A, 'right', t.now())).toBe(true);
  expect(t.combat.throwArmed(t.A, 'left', t.now())).toBe(false);
  t.A.intent.useRight = false;
  t.run(0.05);
  expect(t.combat.throwArmed(t.A, 'right', t.now())).toBe(false);
  // Second throw, then the stock is empty.
  t.A.intent.useRight = true;
  t.run(0.4);
  t.A.intent.useRight = false;
  t.run(0.05);
  t.A.intent.useRight = true;
  t.run(0.4);
  expect(t.combat.daggersReady(t.A, 'right', t.now())).toBe(0);
  expect(t.combat.throwArmed(t.A, 'right', t.now())).toBe(false);
  t.A.intent.useRight = false;
  t.run(0.05);
  // Held through a switch to the blade: not armed.
  const s = await duel({ dist: 30, A: ['throwDagger', 'blade'] });
  s.A.intent.useRight = true;
  s.run(0.1);
  s.A.intent.switchRight = 1;
  s.run(0.05);
  s.A.intent.switchRight = null;
  s.run(0.4);
  expect(s.combat.throwArmed(s.A, 'right', s.now())).toBe(false);
}, T);

test('throwArmed is false when the core cannot pay for the throw, and release then throws nothing', async () => {
  const t = await duel({ dist: 30, A: ['throwDagger'] });
  t.A.intent.yaw = Math.PI;
  t.A.body.gauge = 3; // the throw costs 3 and needs more than that
  t.A.intent.useRight = true;
  t.run(0.4);
  expect(t.combat.throwArmed(t.A, 'right', t.now())).toBe(false);
  t.A.intent.useRight = false;
  t.run(0.05);
  expect(t.combat.projectiles).toHaveLength(0);
}, T);
