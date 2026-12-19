import { expect, test } from 'vitest';
import { duel } from './helpers';

test('shield stops a sniper headshot and costs gauge instead', async () => {
  const t = await duel({ dist: 60, A: ['sniperRifle'], B: [null], BLeft: ['shield'] });
  t.B.intent.useLeft = true;
  t.faceEachOther();
  t.aimAt(t.B, 1.62);
  t.press('right');
  t.run(0.4); // the round flies at 400 m/s
  expect(t.B.body.out).toBe(false);
  expect(t.B.body.maxGauge - t.B.body.gauge).toBe(60);
});

test('shield breaking lets the rest through', async () => {
  const t = await duel({ dist: 60, A: ['sniperRifle'], B: [null], BLeft: ['shield'] });
  t.B.body.gauge = 21;
  t.B.intent.useLeft = true;
  t.faceEachOther();
  t.aimAt(t.B, 1.3);
  t.press('right');
  t.run(0.4); // the round flies at 400 m/s
  expect(t.B.body.out).toBe(true);
});

test('shield facing away does not block', async () => {
  const t = await duel({ dist: 5, A: ['straightShot'], B: [null], BLeft: ['shield'] });
  t.B.intent.yaw = 0; // turns its back
  t.B.intent.useLeft = true;
  t.aimAt(t.B, 1.05);
  t.press('right');
  t.run(0.5);
  expect(t.B.body.maxGauge - t.B.body.gauge).toBe(32);
});

test('jump pad launches a teammate about 12m', async () => {
  const t = await duel({ dist: 30, A: [null], ALeft: ['jumpPad'] });
  t.press('left');
  const ally = t.addAlly({ at: t.A.feet });
  const maxY = t.runTrackMaxY(ally, 2.5);
  expect(maxY).toBeGreaterThan(11);
  expect(maxY).toBeLessThan(13.5);
});

test('jump pad ignores enemies', async () => {
  const t = await duel({ dist: 30, A: [null], ALeft: ['jumpPad'] });
  t.press('left');
  t.B.teleport(t.A.feet);
  const maxY = t.runTrackMaxY(t.B, 1.5);
  expect(maxY).toBeLessThan(0.5);
});

test('jump pad expires after 10s', async () => {
  const t = await duel({ dist: 30, A: [null], ALeft: ['jumpPad'] });
  t.press('left');
  t.run(10.1);
  expect(t.support.pads).toHaveLength(0);
});
