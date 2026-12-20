import { expect, test } from 'vitest';
import { GEARS } from '../../src/data/gears';
import type { Vec3 } from '../../src/core/types';
import { duel, type Duel } from './helpers';

/** Points A at a world point from its eye. */
function aimAtPoint(t: Duel, p: Vec3): void {
  const e = t.A.eye;
  const dx = p.x - e.x;
  const dy = p.y - e.y;
  const dz = p.z - e.z;
  t.A.intent.yaw = Math.atan2(dx, dz);
  t.A.intent.pitch = Math.atan2(dy, Math.hypot(dx, dz));
}

test('a split-1 blast on the target takes 30–36 off it', async () => {
  const t = await duel({ dist: 10, A: ['blastShot'] });
  t.run(0.1);
  t.A.intent.split = 1;
  t.aimAt(t.B, 1.3);
  t.press('right');
  t.run(0.5);
  const lost = t.B.body.maxGauge - t.B.body.gauge;
  expect(lost).toBeGreaterThanOrEqual(30);
  expect(lost).toBeLessThanOrEqual(36);
  expect(t.B.isOut).toBe(false); // never lethal
});

test('a raised shield does not stop the blast', async () => {
  const t = await duel({ dist: 10, A: ['blastShot'], B: [null], BLeft: ['shield'] });
  t.B.intent.useLeft = true;
  t.faceEachOther();
  t.run(0.1);
  t.A.intent.split = 1;
  // The ground 1 m in front of B: under the shield, which would stop any direct shot.
  aimAtPoint(t, { x: 0, y: 0, z: 9 });
  t.press('right');
  t.run(0.5);
  expect(t.B.body.maxGauge - t.B.body.gauge).toBeGreaterThanOrEqual(25);
});

test('a blast on a wall face hurts a target in front of it', async () => {
  // The wall's near face is at z = 11; B stands 1 m in front of it.
  const t = await duel({ dist: 10, A: ['blastShot'], wallAtZ: 11.25 });
  t.run(0.1);
  t.A.intent.split = 1;
  aimAtPoint(t, { x: 1, y: 1.3, z: 11 }); // the wall beside B, missing B
  t.press('right');
  t.run(0.5);
  expect(t.B.body.gauge).toBeLessThan(t.B.body.maxGauge - 20);
});

test('a blast never reaches through a wall', async () => {
  // The wall spans z 8.5..9; B stands 1 m behind it.
  const t = await duel({ dist: 10, A: ['blastShot'], wallAtZ: 8.75 });
  t.run(0.1);
  t.A.intent.split = 1;
  aimAtPoint(t, { x: 0, y: 1.3, z: 8.5 });
  t.press('right');
  t.run(0.25);
  expect(t.combat.blasts).toHaveLength(1); // it went off on the wall's face
  t.run(0.3);
  expect(t.B.body.gauge).toBe(t.B.body.maxGauge);
});

test('split 4 makes four blasts of radius 2 m', async () => {
  const t = await duel({ dist: 40, A: ['blastShot'] });
  t.run(0.1);
  t.A.intent.split = 4;
  aimAtPoint(t, { x: 0, y: 0, z: 10 });
  t.press('right');
  t.run(0.3);
  expect(t.combat.blasts).toHaveLength(4);
  for (const b of t.combat.blasts) expect(b.r).toBeCloseTo(2, 5);
  t.run(0.5);
  expect(t.combat.blasts).toHaveLength(0); // pruned after 0.4 s
});

test('a blast never hurts the shooter or a teammate', async () => {
  const t = await duel({ dist: 40, A: ['blastShot'] });
  const ally = t.addAlly({ at: { x: 1, y: 0, z: 1 } });
  t.run(0.1);
  t.A.intent.split = 1;
  aimAtPoint(t, { x: 0, y: 0, z: 1 });
  t.press('right');
  t.run(0.3);
  expect(t.combat.blasts).toHaveLength(1);
  expect(t.A.body.gauge).toBe(t.A.body.maxGauge - GEARS.blastShot.cost);
  expect(ally.body.gauge).toBe(ally.body.maxGauge);
});
