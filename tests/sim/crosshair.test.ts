import { describe, expect, test } from 'vitest';
import { duel } from './helpers';
import { forward } from '../../src/core/types';
import { launchPitch } from '../../src/core/ballistics';
import { arcPitch } from '../../src/sim/aim';

const T = 120000;
/** Took damage or was sent home (a lethal gear on the chest core is an out with the core untouched). */
const hurt = (c: { body: { gauge: number; maxGauge: number; out: boolean } }) => c.body.gauge < c.body.maxGauge || c.body.out;
const dist = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

test('a straight shot hits the chest the crosshair is on', async () => {
  const t = await duel({ dist: 10, A: ['straightShot'] });
  t.crosshairAt(t.B.chest);
  t.press('right');
  t.run(1);
  expect(hurt(t.B)).toBe(true);
}, T);

test('a dagger thrown from the left hand hits the chest the crosshair is on, 25 m away', async () => {
  const t = await duel({ dist: 25, ALeft: ['throwDagger'] });
  t.crosshairAt(t.B.chest);
  t.A.intent.useLeft = true;
  t.run(0.4);
  t.A.intent.useLeft = false;
  t.run(1);
  expect(hurt(t.B)).toBe(true);
}, T);

test('a blade swing strikes the crosshair point with its centre', async () => {
  const t = await duel({ dist: 1.8, A: ['blade'] });
  t.crosshairAt(t.B.chest);
  t.press('right');
  t.run(0.25);
  expect(hurt(t.B)).toBe(true);
  // The flash ends where the centre ray struck: on the chest the crosshair is on, not beside it.
  expect(dist(t.combat.flashes[0].to, t.B.chest)).toBeLessThan(0.35);
}, T);

test('a lance thrust strikes the crosshair point with its centre', async () => {
  const t = await duel({ dist: 3.5, A: ['lance'] });
  t.crosshairAt(t.B.chest);
  t.press('right');
  t.run(0.25);
  expect(hurt(t.B)).toBe(true);
  // The flash ends where the centre ray struck: on the chest the crosshair is on, not beside it.
  expect(dist(t.combat.flashes[0].to, t.B.chest)).toBeLessThan(0.35);
}, T);

test('without a view offset a shot flies along yaw and pitch as before', async () => {
  const t = await duel({ dist: 10, A: ['fastSniper'] });
  t.A.intent.yaw = 0.5; // away from B, slightly up: the round stays in flight
  t.A.intent.pitch = 0.05;
  t.press('right');
  t.run(0.02);
  const p = t.combat.projectiles[0];
  const s = Math.hypot(p.vel.x, p.vel.y, p.vel.z);
  const f = forward(t.A.yaw, t.A.pitch);
  expect(p.vel.x / s).toBeCloseTo(f.x, 6);
  expect(p.vel.y / s).toBeCloseTo(f.y, 6);
  expect(p.vel.z / s).toBeCloseTo(f.z, 6);
}, T);

test('an enemy between the camera and the player does not pull the shot backward', async () => {
  const t = await duel({ dist: -1.5, A: ['straightShot'] });
  t.run(0.05);
  // A view line from straight behind at chest height: it crosses B's torso before it reaches A's eye.
  t.A.intent.yaw = 0;
  t.A.intent.pitch = 0;
  t.A.intent.viewOffset = { x: 0, y: -0.3, z: -3.2 };
  t.run(0.02);
  expect(t.combat.aimPoint(t.A, [t.A, t.B]).z).toBeGreaterThan(t.A.eye.z + 1);
}, T);

test('the crosshair passes a teammate to the enemy behind', async () => {
  const t = await duel({ dist: 10, A: ['straightShot'], allyBetween: true });
  t.crosshairAt(t.B.chest);
  t.run(0.02);
  const p = t.combat.aimPoint(t.A, [t.A, t.B, t.ally!]);
  expect(Math.abs(p.z - t.B.chest.z)).toBeLessThan(0.3);
}, T);

test('on the sky the crosshair point is the far end of the view line', async () => {
  const t = await duel({ dist: 10, A: ['straightShot'] });
  t.crosshairAt({ x: 0, y: 30, z: 40 });
  t.run(0.02);
  expect(dist(t.combat.aimPoint(t.A, [t.A, t.B]), t.A.eye)).toBeGreaterThan(396);
}, T);

test('an enemy hugging the player still gets a finite swing', async () => {
  const t = await duel({ dist: 0.6, A: ['blade'] });
  t.crosshairAt(t.B.chest);
  t.press('right');
  t.run(0.5);
  const fl = t.combat.flashes[0] ?? null;
  if (fl) expect(Number.isFinite(fl.to.x + fl.to.y + fl.to.z)).toBe(true);
  expect(hurt(t.B)).toBe(true);
}, T);

describe('the arc shot picks its arc', () => {
  const ARC = { speed: 35, gravity: 20, range: 70 };

  test('arcPitch takes the low arc over open ground', async () => {
    const t = await duel({ dist: 30, A: ['arcShot'] });
    const to = { x: 0, y: 0, z: 20 };
    const got = arcPitch(t.world, t.A.eye, to, ARC.speed, ARC.gravity, ARC.range);
    expect(got).toBeCloseTo(launchPitch(t.A.eye, to, ARC.speed, ARC.gravity, false)!, 9);
  }, T);

  test('arcPitch takes the high arc when a wall is in the way', async () => {
    const t = await duel({ dist: 40, A: ['arcShot'], wallAtZ: 20 });
    const to = { x: 0, y: 0, z: 26 };
    const got = arcPitch(t.world, t.A.eye, to, ARC.speed, ARC.gravity, ARC.range);
    expect(got).toBeCloseTo(launchPitch(t.A.eye, to, ARC.speed, ARC.gravity, true)!, 9);
  }, T);

  test('arcPitch goes out at 45° when the point is out of reach', async () => {
    const t = await duel({ dist: 30, A: ['arcShot'] });
    expect(arcPitch(t.world, t.A.eye, { x: 0, y: 0, z: 200 }, ARC.speed, ARC.gravity, ARC.range)).toBeCloseTo(Math.PI / 4, 9);
  }, T);

  test('an arc shot hits the chest the crosshair is on, 20 m away, with the view kept level', async () => {
    const t = await duel({ dist: 20, A: ['arcShot'] });
    t.crosshairAt(t.B.chest);
    expect(Math.abs(t.A.intent.pitch)).toBeLessThan(0.1);
    t.press('right');
    t.run(2);
    expect(hurt(t.B)).toBe(true);
  }, T);
});

test('a cloaked enemy beyond the reveal range does not catch the crosshair; within it, it does', async () => {
  const far = await duel({ dist: 20, A: ['straightShot'], BLeft: ['cloak'] });
  far.B.cloaked = true;
  far.B.cloakHand = 'left';
  far.crosshairAt(far.B.chest);
  far.run(0.02);
  // The line passes the hidden enemy and goes on (to the ground well beyond): the crosshair cannot find it.
  expect(far.combat.aimPoint(far.A, [far.A, far.B]).z).toBeGreaterThan(far.B.chest.z + 5);

  const near = await duel({ dist: 8, A: ['straightShot'], BLeft: ['cloak'] });
  near.B.cloaked = true;
  near.B.cloakHand = 'left';
  near.crosshairAt(near.B.chest);
  near.run(0.02);
  expect(Math.abs(near.combat.aimPoint(near.A, [near.A, near.B]).z - near.B.chest.z)).toBeLessThan(0.3);
}, T);
