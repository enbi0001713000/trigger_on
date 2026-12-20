import { expect, test } from 'vitest';
import { canSee } from '../../src/sim/ai/perception';
import { AI_SKILLS } from '../../src/data/difficulty';
import { duel } from './helpers';

test('sees an enemy in front within range', async () => {
  const t = await duel({ dist: 50 });
  t.faceEachOther();
  expect(canSee(t.world, t.A, t.B, AI_SKILLS.hard)).toBe(true);
});

test('does not see behind a wall', async () => {
  const t = await duel({ dist: 10, wallAtZ: 5 });
  t.faceEachOther();
  expect(canSee(t.world, t.A, t.B, AI_SKILLS.hard)).toBe(false);
});

test('does not see outside the field of view or beyond range', async () => {
  const t = await duel({ dist: 50 });
  t.A.yaw = Math.PI;
  expect(canSee(t.world, t.A, t.B, AI_SKILLS.hard)).toBe(false);
  const f = await duel({ dist: 160 });
  f.faceEachOther();
  expect(canSee(f.world, f.A, f.B, AI_SKILLS.hard)).toBe(false);
});

test('a cloaked enemy is unseen at 20 m and seen at 10 m', async () => {
  const far = await duel({ dist: 20 });
  far.faceEachOther();
  far.B.cloaked = true;
  expect(canSee(far.world, far.A, far.B, AI_SKILLS.hard)).toBe(false);
  const near = await duel({ dist: 10 });
  near.faceEachOther();
  near.B.cloaked = true;
  expect(canSee(near.world, near.A, near.B, AI_SKILLS.hard)).toBe(true);
});
