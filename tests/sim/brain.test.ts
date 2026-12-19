import { expect, test } from 'vitest';
import { AI_SKILLS } from '../../src/data/difficulty';
import type { GearId } from '../../src/data/gears';
import { aiVsDummy, cityDuelAI, cityTeam, crowdAroundPlayer, dist2D } from './helpers';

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

/** Hold position (a move order to where it stands) so the AI keeps facing the enemy instead of patrolling away. */
const holdStill = (t: { me: { feet: { x: number; y: number; z: number }; order: unknown } }) => {
  t.me.order = { kind: 'move', point: t.me.feet };
};

test('does not engage before the spot time, then engages', async () => {
  const t = await cityDuelAI(1, 15, AI_SKILLS.easy);
  holdStill(t);
  t.run(0.5);
  expect(t.brain.mode).not.toBe('engage');
  t.run(0.6);
  expect(t.brain.mode).toBe('engage');
  expect(t.brain.targetId).toBe('red-1');
}, 120000);

test('losing sight resets the spot timer', async () => {
  const t = await cityDuelAI(1, 15, AI_SKILLS.easy);
  holdStill(t);
  const back = t.enemy.feet;
  t.run(0.5);
  const me = t.me.feet;
  t.enemy.teleport({ x: me.x + (me.x - back.x) * 1.3, y: back.y, z: me.z + (me.z - back.z) * 1.3 });
  t.run(0.3);
  expect(t.brain.spotted('red-1')).toBe(false);
  t.enemy.teleport(back);
  t.run(0.5);
  expect(t.brain.mode).not.toBe('engage');
  t.run(0.5);
  expect(t.brain.mode).toBe('engage');
}, 120000);

test('easy aim stays wide after long tracking', async () => {
  const t = await cityDuelAI(1, 15, AI_SKILLS.easy);
  holdStill(t);
  const max = (AI_SKILLS.easy.aimErrorDeg * Math.PI) / 180;
  // Spotted at 0.8s; by 3s it has tracked the target for over 1.5s, so the error has settled to its floor.
  t.run(3);
  const samples: number[] = [];
  for (let i = 0; i < 40; i++) {
    t.run(0.1);
    samples.push(Math.abs(t.brain.aimError.yaw));
  }
  for (const s of samples) expect(s).toBeLessThanOrEqual(max + 1e-9);
  expect(Math.max(...samples)).toBeGreaterThan(0.35 * max);
}, 120000);

/** The crowd's AIs strafe and drift into each other's view after about 2 s (they are free-for-all enemies), so cap tests look at 1.5 s. */
const onPlayer = (t: { brains: { mode: string; targetId: string | null }[] }) =>
  t.brains.filter((b) => b.mode === 'engage' && b.targetId === 'blue-1').length;

test('easy: one enemy engages the player, the others watch', async () => {
  const t = await crowdAroundPlayer(AI_SKILLS.easy);
  t.run(1.5);
  expect(onPlayer(t)).toBe(1);
  expect(t.brains.filter((b) => b.mode === 'watch' && b.targetId === 'blue-1').length).toBe(2);
}, 120000);

test('hard: no cap on enemies engaging the player', async () => {
  const t = await crowdAroundPlayer(AI_SKILLS.hard);
  t.run(1.5);
  expect(onPlayer(t)).toBe(3);
}, 120000);

test('a capped enemy hit by the player engages it', async () => {
  const t = await crowdAroundPlayer(AI_SKILLS.easy);
  t.run(1.5);
  const i = t.brains.findIndex((b) => b.mode === 'watch');
  expect(i).toBeGreaterThanOrEqual(0);
  t.enemies[i].lastDamagedBy = 'blue-1';
  t.enemies[i].lastDamagedAt = t.time();
  t.run(0.3);
  expect(t.brains[i].mode).toBe('engage');
  expect(t.brains[i].targetId).toBe('blue-1');
}, 120000);

test('a capped enemy keeps going without errors', async () => {
  const t = await crowdAroundPlayer(AI_SKILLS.easy, 2);
  expect(() => t.run(3)).not.toThrow();
  expect(onPlayer(t)).toBe(1);
  expect(t.brains.some((b) => b.mode === 'watch')).toBe(true);
}, 120000);

test('AI splits its shots by distance: 8 pellets inside 15 m, 4 beyond', async () => {
  const t = await cityDuelAI(1, 12);
  const seen = new Set<number>();
  for (let i = 0; i < 30; i++) {
    t.run(0.1);
    if (t.brain.mode !== 'engage') continue;
    const d = Math.hypot(t.me.feet.x - t.enemy.feet.x, t.me.feet.z - t.enemy.feet.z);
    if (Math.abs(d - 15) < 0.7) continue;
    expect(t.me.split).toBe(d < 15 ? 8 : 4);
    seen.add(t.me.split);
  }
  expect(seen.has(8)).toBe(true);
}, 120000);

const L = (right: (GearId | null)[], left: (GearId | null)[] = []) => ({
  right: [...right, null, null, null, null].slice(0, 4),
  left: [...left, null, null, null, null].slice(0, 4),
});

test('AI with a lance closes in and thrusts from about 3 m', async () => {
  const t = await cityDuelAI(1, 12, AI_SKILLS.hard, L(['lance']));
  let thrustAt: number | null = null;
  for (let i = 0; i < 60 && thrustAt === null; i++) {
    t.run(0.1);
    if (t.me.hands.right.readyAt > 0) thrustAt = Math.hypot(t.me.feet.x - t.enemy.feet.x, t.me.feet.z - t.enemy.feet.z);
  }
  expect(thrustAt).not.toBeNull();
  expect(thrustAt!).toBeLessThan(4.2);
  t.run(1);
  // A chest-core thrust is a vital out, which leaves the gauge as it was.
  expect(t.enemy.isOut || t.enemy.body.gauge < t.enemy.body.maxGauge).toBe(true);
}, 120000);

test('AI with a dagger throws at 15 m, holding at least 0.3 s', async () => {
  const t = await cityDuelAI(1, 15, AI_SKILLS.hard, L(['throwDagger']));
  let heldFrom: number | null = null;
  let longest = 0;
  for (let i = 0; i < 300; i++) {
    t.run(1 / 60);
    const now = i / 60;
    if (t.me.intent.useRight) heldFrom ??= now;
    else if (heldFrom !== null) {
      longest = Math.max(longest, now - heldFrom);
      heldFrom = null;
    }
  }
  expect(longest).toBeGreaterThanOrEqual(0.3);
  expect(t.enemy.body.gauge).toBeLessThan(t.enemy.body.maxGauge);
}, 120000);

test('AI lobs arc shots at an enemy it saw step behind a wall, and stops after 3 s', async () => {
  const t = await aiVsDummy({ loadout: L(['arcShot', 'straightShot']), enemyAt: { x: 14, y: 0, z: 30 }, wallAtZ: 20 });
  t.run(1.5); // spotted in the open
  expect(t.brain.mode).toBe('engage');
  t.enemy.teleport({ x: 0, y: 0, z: 30 }); // behind the wall
  t.run(1);
  expect(t.brain.mode).toBe('lob');
  const before = t.me.body.gauge;
  t.run(1);
  expect(t.me.body.gauge).toBeLessThan(before); // it fires
  expect(t.combat.projectiles.some((p) => p.gear === 'arcShot') || t.enemy.body.gauge < t.enemy.body.maxGauge).toBe(true);
  t.run(1.5);
  expect(t.brain.mode).not.toBe('lob');
}, 120000);

test('AI never lobs at an enemy in plain sight', async () => {
  const t = await aiVsDummy({ loadout: L(['arcShot', 'straightShot']), enemyAt: { x: 0, y: 0, z: 30 } });
  for (let i = 0; i < 20; i++) {
    t.run(0.2);
    expect(t.brain.mode).not.toBe('lob');
  }
}, 120000);

const drawn = (c: { hands: { right: { slots: (string | null)[]; active: number } } }) => c.hands.right.slots[c.hands.right.active];

test('AI picks the blast shot against a shielding target at 20 m', async () => {
  const t = await aiVsDummy({
    loadout: { right: ['straightShot', 'blastShot', null, null], left: [null, null, null, null] },
    enemyAt: { x: 0, y: 0, z: 20 },
    enemyLoadout: { right: [null, null, null, null], left: ['shield', null, null, null] },
  });
  t.enemy.intent.useLeft = true;
  t.enemy.body.maxGauge = t.enemy.body.gauge = 1e6; // stays up for the whole test
  t.run(2);
  expect(t.brain.mode).toBe('engage');
  expect(drawn(t.me)).toBe('blastShot');
});

test('AI keeps the straight shot against an open target at 20 m', async () => {
  const t = await aiVsDummy({
    loadout: { right: ['straightShot', 'blastShot', null, null], left: [null, null, null, null] },
    enemyAt: { x: 0, y: 0, z: 20 },
  });
  t.enemy.body.maxGauge = t.enemy.body.gauge = 1e6;
  t.run(2);
  expect(t.brain.mode).toBe('engage');
  expect(drawn(t.me)).toBe('straightShot');
});

test('AI picks the blast shot against a target standing 1 m in front of a wall', async () => {
  const t = await aiVsDummy({
    loadout: { right: ['straightShot', 'blastShot', null, null], left: [null, null, null, null] },
    enemyAt: { x: 0, y: 0, z: 20 },
    wallAtZ: 21.5,
  });
  t.enemy.body.maxGauge = t.enemy.body.gauge = 1e6;
  t.run(2);
  expect(t.brain.mode).toBe('engage');
  expect(drawn(t.me)).toBe('blastShot');
});

test('AI with a heavy rifle charges about 1 s before firing at a still target', async () => {
  const t = await aiVsDummy({
    loadout: { right: ['heavySniper', null, null, null], left: [null, null, null, null] },
    enemyAt: { x: 0, y: 0, z: 70 },
  });
  t.enemy.body.maxGauge = t.enemy.body.gauge = 1e6;
  const holds: number[] = [];
  const rounds = new Set<number>();
  let since: number | null = null;
  for (let i = 0; i < 6 * 60; i++) {
    t.run(1 / 60);
    for (const p of t.combat.projectiles) if (p.gear === 'heavySniper') rounds.add(p.id);
    const down = t.me.intent.useRight;
    if (down && since === null) since = i;
    if (!down && since !== null) {
      holds.push((i - since) / 60);
      since = null;
    }
  }
  expect(holds.length).toBeGreaterThan(0);
  for (const h of holds) {
    expect(h).toBeGreaterThanOrEqual(1.0);
    expect(h).toBeLessThan(1.35);
  }
  expect(rounds.size).toBe(holds.length); // every hold fired a round (none wasted on the cooldown)
});

test('spotting a cloaked enemy at 10 m takes twice the spot time', async () => {
  const t = await aiVsDummy({
    loadout: { right: ['straightShot', null, null, null], left: [null, null, null, null] },
    enemyAt: { x: 0, y: 0, z: 10 },
    enemyLoadout: { right: [null, null, null, null], left: ['cloak', null, null, null] },
    skill: AI_SKILLS.easy,
  });
  t.me.order = { kind: 'move', point: t.me.feet };
  t.enemy.cloaked = true;
  t.enemy.cloakHand = 'left';
  t.run(1.2);
  expect(t.brain.spotted('red-1')).toBe(false); // easy spots in 0.8 s, a cloaked enemy in 1.6 s
  t.run(0.6);
  expect(t.brain.spotted('red-1')).toBe(true);
});

test('AI cloaks while seeking a target above half gauge; attacking ends it', async () => {
  const t = await aiVsDummy({
    loadout: { right: ['straightShot', null, null, null], left: ['cloak', null, null, null] },
    enemyAt: { x: 0, y: 0, z: 25 },
    wallAtZ: 12,
  });
  t.enemy.body.maxGauge = t.enemy.body.gauge = 1e6;
  t.me.order = { kind: 'focus', targetId: 'red-1' };
  t.run(1);
  expect(t.brain.mode).toBe('seekTarget');
  expect(t.me.cloaked).toBe(true);
  const f = t.me.feet; // steps out 6 m in front of the AI
  t.enemy.teleport({ x: f.x + Math.sin(t.me.yaw) * 6, y: 0, z: f.z + Math.cos(t.me.yaw) * 6 });
  t.run(2);
  expect(t.brain.mode).toBe('engage');
  expect(t.me.cloaked).toBe(false);
});
