import { expect, test } from 'vitest';
import { duel } from './helpers';

test('blade aimed at the chest core is an instant vital out', async () => {
  const t = await duel({ dist: 1.5, A: ['blade'] });
  t.aimAt(t.B, 1.3);
  t.press('right');
  t.run(0.3);
  expect(t.B.body.outCause).toBe('vital');
});

test('blade out of range does nothing', async () => {
  const t = await duel({ dist: 3.0, A: ['blade'] });
  t.aimAt(t.B, 1.3);
  t.press('right');
  t.run(0.3);
  expect(t.B.body.gauge).toBe(t.B.body.maxGauge);
});

test('straight shot at 5m: 4 pellets x 8 on the torso, costs 6', async () => {
  const t = await duel({ dist: 5, A: ['straightShot'] });
  t.aimAt(t.B, 1.05); // aimed at the belly, all 4 pellets miss the vital core and hit the torso
  t.press('right');
  t.run(0.5);
  expect(t.B.body.maxGauge - t.B.body.gauge).toBe(32);
  expect(t.A.body.maxGauge - t.A.body.gauge).toBe(6);
});

test('straight shot split 1 at 5 m: one pellet of 38.4 on the torso', async () => {
  const t = await duel({ dist: 5, A: ['straightShot'] });
  t.A.intent.split = 1;
  t.aimAt(t.B, 1.05);
  t.press('right');
  t.run(0.5);
  expect(t.B.body.maxGauge - t.B.body.gauge).toBeCloseTo(38.4);
  expect(t.A.body.maxGauge - t.A.body.gauge).toBe(6);
});

test('split 8 at 5 m: up to eight pellets of 4', async () => {
  const t = await duel({ dist: 5, A: ['straightShot'] });
  t.A.intent.split = 8;
  t.aimAt(t.B, 1.05);
  t.press('right');
  t.run(0.02);
  expect(t.combat.projectiles).toHaveLength(8);
  expect(t.combat.projectiles.every((p) => p.damage === 4)).toBe(true);
  t.run(0.5);
  // The 8-pellet ring is wide enough that its top pellet can reach the chest core (x2, not lethal).
  const dealt = t.B.body.maxGauge - t.B.body.gauge;
  expect(dealt).toBeGreaterThan(0);
  expect(dealt).toBeLessThanOrEqual(8 * 4 * 2);
  expect(dealt % 4).toBe(0);
});

test('homing split 2: both pellets chase the same target', async () => {
  const t = await duel({ dist: 25, A: ['homingShot'] });
  t.A.intent.split = 2;
  t.aimAt(t.B, 1.3);
  t.press('right');
  t.run(0.02);
  expect(t.combat.projectiles).toHaveLength(2);
  expect(t.combat.projectiles.map((p) => p.targetId)).toEqual(['red-1', 'red-1']);
});

test('cooldown blocks a second shot within 0.6s', async () => {
  const t = await duel({ dist: 5, A: ['straightShot'] });
  t.aimAt(t.B, 1.05);
  t.press('right');
  t.run(0.2);
  t.press('right');
  t.run(0.3);
  expect(t.A.body.maxGauge - t.A.body.gauge).toBe(6);
});

test('wall stops bullets', async () => {
  const t = await duel({ dist: 5, A: ['straightShot'], wallAtZ: 2.5 });
  t.aimAt(t.B, 1.05);
  t.press('right');
  t.run(0.5);
  expect(t.B.body.gauge).toBe(t.B.body.maxGauge);
});

test('homing bullets reach a target that steps sideways', async () => {
  const t = await duel({ dist: 25, A: ['homingShot'] });
  t.aimAt(t.B, 1.3);
  t.press('right');
  t.B.intent.moveX = 1;
  t.run(1.5);
  expect(t.B.body.gauge).toBeLessThan(t.B.body.maxGauge);
});

test('sniper headshot at 100m is a vital out', async () => {
  const t = await duel({ dist: 100, A: ['sniperRifle'] });
  t.aimAt(t.B, 1.62);
  t.press('right');
  t.run(0.4); // the round flies at 400 m/s
  expect(t.B.body.outCause).toBe('vital');
});

test('sniper cannot fire with a lost arm', async () => {
  const t = await duel({ dist: 50, A: ['sniperRifle'] });
  t.A.body.limbs.armL.lost = true;
  t.aimAt(t.B, 1.62);
  t.press('right');
  t.run(0.05);
  expect(t.B.body.out).toBe(false);
});

test('no shot when gauge would not stay above cost', async () => {
  const t = await duel({ dist: 5, A: ['straightShot'] });
  t.A.body.gauge = 6;
  t.aimAt(t.B, 1.05);
  t.press('right');
  t.run(0.5);
  expect(t.B.body.gauge).toBe(t.B.body.maxGauge);
});

test('bullets pass through teammates', async () => {
  const t = await duel({ dist: 5, A: ['straightShot'], allyBetween: true });
  t.aimAt(t.B, 1.05);
  t.press('right');
  t.run(0.5);
  expect(t.ally!.body.gauge).toBe(t.ally!.body.maxGauge);
  expect(t.B.body.gauge).toBeLessThan(t.B.body.maxGauge);
});

test('every shot emits a ShotEvent', async () => {
  const t = await duel({ dist: 5, A: ['straightShot'] });
  t.press('right');
  t.run(0.1);
  expect(t.shots).toHaveLength(1);
});

test('damage and shield blocks record the attacker', async () => {
  const hit = await duel({ dist: 5, A: ['straightShot'] });
  hit.aimAt(hit.B, 1.05);
  hit.press('right');
  hit.run(0.5);
  expect(hit.B.lastDamagedBy).toBe(hit.A.id);

  const blocked = await duel({ dist: 60, A: ['sniperRifle'], B: [null], BLeft: ['shield'] });
  blocked.B.intent.useLeft = true;
  blocked.faceEachOther();
  blocked.aimAt(blocked.B, 1.62);
  blocked.press('right');
  blocked.run(0.4);
  expect(blocked.B.body.gauge).toBeLessThan(blocked.B.body.maxGauge);
  expect(blocked.B.lastDamagedBy).toBe(blocked.A.id);
});

test('an arc shot lobbed over a 6 m wall hits a target behind it', async () => {
  const { launchPitch } = await import('../../src/core/ballistics');
  const { GEARS } = await import('../../src/data/gears');
  const t = await duel({ dist: 30, A: ['arcShot'], wallAtZ: 20 });
  t.run(0.1);
  const pitch = launchPitch(t.A.eye, t.B.chest, GEARS.arcShot.projectileSpeed, GEARS.arcShot.gravity, true)!;
  expect(pitch).not.toBeNull();
  t.A.intent.yaw = 0;
  t.A.intent.pitch = pitch;
  t.press('right');
  t.run(4);
  expect(t.B.body.gauge).toBeLessThan(t.B.body.maxGauge);
}, 120000);

test('a straight shot at the same target is stopped by the wall', async () => {
  const t = await duel({ dist: 30, A: ['straightShot'], wallAtZ: 20 });
  t.aimAt(t.B, 1.3);
  t.press('right');
  t.run(1);
  expect(t.B.body.gauge).toBe(t.B.body.maxGauge);
}, 120000);
