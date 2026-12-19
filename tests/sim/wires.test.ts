import { expect, test } from 'vitest';
import { GEARS } from '../../src/data/gears';
import type { Vec3 } from '../../src/core/types';
import { makeTraining, TOWER_FACES, WALLED_FACES, wireWorld } from './helpers';

type W = Awaited<ReturnType<typeof wireWorld>>;

/** A strings a wire from `a` to `b`: aim, press, aim, press. */
function string(t: W, a: Vec3, b: Vec3): void {
  t.aimAt(a);
  t.run(0.05);
  t.press('left');
  t.run(0.05);
  t.aimAt(b);
  t.run(0.05);
  t.press('left');
  t.run(0.05);
}

/** The towers' wire, strung by A from the ground south of it. */
async function towerWire(more: Vec3[] = []): Promise<W> {
  const t = await wireWorld({ more });
  string(t, TOWER_FACES.west, TOWER_FACES.east);
  expect(t.wires.wires).toHaveLength(1);
  return t;
}

/** Puts `c` hanging under the middle of the tower wire, facing east, and grabs. */
function grabAt(t: W, c: W['A'], x = 0): void {
  c.teleport({ x, y: 8 - 1.8, z: 0 });
  c.intent.yaw = Math.PI / 2;
  c.intent.grab = true;
}

test('two presses on two towers string a wire; it costs 4 on the second press', async () => {
  const t = await wireWorld();
  t.aimAt(TOWER_FACES.west);
  t.run(0.05);
  t.press('left');
  t.run(0.05);
  expect(t.wires.pending(t.A)).not.toBeNull();
  expect(t.A.body.gauge).toBe(100);
  t.aimAt(TOWER_FACES.east);
  t.run(0.05);
  t.press('left');
  t.run(0.05);
  expect(t.wires.wires).toHaveLength(1);
  expect(t.A.body.gauge).toBe(100 - GEARS.wire.cost);
  expect(t.wires.pending(t.A)).toBeNull();
  const w = t.wires.wires[0];
  expect(w.ownerId).toBe('blue-1');
  expect(Math.abs(w.a.x - w.b.x)).toBeCloseTo(26, 0);
});

test('a wire through a wall is refused, and so is one longer than 40 m', async () => {
  const walled = await wireWorld({ at: { x: 0, y: 0, z: 30 } });
  const refused: unknown[] = [];
  walled.wires.on((e) => refused.push(e));
  string(walled, WALLED_FACES.west, WALLED_FACES.east);
  expect(walled.wires.wires).toHaveLength(0);
  expect(walled.A.body.gauge).toBe(100);
  expect(refused).toHaveLength(1);

  const long = await wireWorld({ at: { x: 0, y: 0, z: 20 } });
  string(long, TOWER_FACES.west, WALLED_FACES.east);
  expect(long.wires.wires).toHaveLength(0);
  expect(long.A.body.gauge).toBe(100);
});

test('the first anchor lapses after 5 s', async () => {
  const t = await wireWorld();
  t.aimAt(TOWER_FACES.west);
  t.run(0.05);
  t.press('left');
  t.run(0.05);
  expect(t.wires.pending(t.A)).not.toBeNull();
  t.run(5.1);
  expect(t.wires.pending(t.A)).toBeNull();
});

test("a fourth wire removes the owner's oldest", async () => {
  const t = await wireWorld();
  for (const y of [8, 7, 6, 5]) string(t, { ...TOWER_FACES.west, y }, { ...TOWER_FACES.east, y });
  expect(t.wires.wires).toHaveLength(3);
  const ids = t.wires.wires.map((w) => w.id);
  expect(ids).toEqual([...ids].sort((a, b) => a - b));
  expect(t.wires.wires.map((w) => Math.round(w.a.y))).toEqual([7, 6, 5]);
});

test('a combatant dropped onto a wire stands on it', async () => {
  const t = await towerWire();
  t.A.teleport({ x: 0, y: 9, z: 0 });
  t.run(1);
  expect(t.A.feet.y).toBeGreaterThanOrEqual(8.1 - 0.3);
});

test('sideways input on a wire is damped', async () => {
  const along = await towerWire();
  along.A.teleport({ x: 0, y: 8.2, z: 0 });
  along.A.intent.yaw = Math.PI / 2; // facing east, along the wire
  along.run(0.5);
  const x0 = along.A.feet.x;
  along.A.intent.moveZ = 1;
  along.run(0.25);
  const alongDist = Math.abs(along.A.feet.x - x0);

  const side = await towerWire();
  side.A.teleport({ x: 0, y: 8.2, z: 0 });
  side.A.intent.yaw = Math.PI / 2;
  side.run(0.5);
  const z0 = side.A.feet.z;
  side.A.intent.moveX = 1; // to the right: south, across the wire
  side.run(0.25);
  const drift = Math.abs(side.A.feet.z - z0);
  expect(alongDist).toBeGreaterThan(1);
  expect(drift).toBeLessThanOrEqual(alongDist * 0.31);
  expect(side.A.feet.y).toBeGreaterThan(7.5); // still up on the wire
});

test('F near a wire slides toward the end faced at 18 m/s and lets go at the end', async () => {
  const t = await towerWire();
  grabAt(t, t.A);
  t.run(0.5);
  expect(t.wires.sliding(t.A)).toBe(true);
  expect(t.A.feet.x).toBeGreaterThan(8);
  expect(t.A.feet.x).toBeLessThan(10);
  expect(t.A.feet.y).toBeCloseTo(8 - 1.9, 0);
  t.run(0.5);
  expect(t.wires.sliding(t.A)).toBe(false);
  expect(t.A.feet.x).toBeGreaterThan(11.5);
});

test('jump lets go mid-slide', async () => {
  const t = await towerWire();
  grabAt(t, t.A);
  t.run(0.2);
  expect(t.wires.sliding(t.A)).toBe(true);
  t.A.intent.jump = true;
  t.run(1 / 60);
  t.A.intent.jump = false;
  expect(t.wires.sliding(t.A)).toBe(false);
  const y = t.A.feet.y;
  t.run(1);
  expect(t.A.feet.y).toBeLessThan(y); // falling, not held
});

test('the owner going out removes the wire and drops its slider', async () => {
  const t = await towerWire([{ x: 0, y: 0, z: 5 }]);
  const [b] = t.others;
  grabAt(t, b, -5);
  t.run(0.1);
  expect(t.wires.sliding(b)).toBe(true);
  t.A.body.out = true;
  t.A.body.outCause = 'gauge';
  t.run(0.05);
  expect(t.wires.wires).toHaveLength(0);
  expect(t.wires.sliding(b)).toBe(false);
  const y = b.feet.y;
  t.run(0.5);
  expect(b.feet.y).toBeLessThan(y);
});

test('a slider going out mid-slide leaves no slide behind', async () => {
  const t = await towerWire([{ x: 0, y: 0, z: 5 }]);
  const [b] = t.others;
  grabAt(t, b, -5);
  t.run(0.1);
  expect(t.wires.sliding(b)).toBe(true);
  b.body.out = true;
  b.body.outCause = 'gauge';
  expect(() => t.run(0.2)).not.toThrow();
  expect(t.wires.sliding(b)).toBe(false);
  expect(t.wires.wires).toHaveLength(1); // the owner's wire stays
});

test('shots and sight pass through wires', async () => {
  const t = await towerWire();
  expect(t.world.raycast({ x: 0, y: 7, z: -5 }, { x: 0, y: 9, z: 5 }).hit).toBe(false);
});

test('dispose removes the wire colliders', async () => {
  const t = await wireWorld();
  const before = t.world.physics.getBodies().length;
  string(t, TOWER_FACES.west, TOWER_FACES.east);
  expect(t.world.physics.getBodies().length).toBe(before + 1);
  expect(() => t.wires.dispose()).not.toThrow();
  expect(t.wires.wires).toHaveLength(0);
  expect(t.world.physics.getBodies().length).toBe(before);
});

test('a wire between two faces in one plane (boxes side by side) is strung', async () => {
  // The training ground's 6 m and 10 m boxes have their fronts on z = 30.
  const m = await makeTraining({ right: [null, null, null, null], left: ['wire', null, null, null] });
  const me = m.player()!;
  const aim = (q: Vec3) => {
    const e = me.eye;
    me.yaw = Math.atan2(q.x - e.x, q.z - e.z);
    me.pitch = Math.atan2(q.y - e.y, Math.hypot(q.x - e.x, q.z - e.z));
  };
  for (const y of [2, 3, 4, 5]) {
    aim({ x: -20, y, z: 32 });
    m.wires.handleUse(me, 'left', true, m.time);
    expect(m.wires.pending(me)).not.toBeNull();
    aim({ x: -10, y, z: 32 });
    m.wires.handleUse(me, 'left', true, m.time);
  }
  expect(m.wires.wires).toHaveLength(3); // all four strung; the oldest made way for the fourth
});

test('a wire between two building fronts that are not quite flush is strung', async () => {
  // Fronts at z = 50.02 (west box) and z = 50 (east box): the straight line between the anchors runs 2 cm inside
  // the east box near its end, so the clearance check must stand off the surfaces it was aimed at.
  const t = await wireWorld({
    at: { x: -15, y: 0, z: 30 },
    extra: [
      { w: 4, h: 10, d: 4, x: -20, z: 52.02 },
      { w: 4, h: 10, d: 4, x: -10, z: 52 },
    ],
  });
  string(t, { x: -20, y: 4, z: 50.02 }, { x: -10, y: 4, z: 50 });
  expect(t.wires.wires).toHaveLength(1);
});

test('after sliding into the end at a wall, the slider drops free and can walk away', async () => {
  const t = await towerWire();
  grabAt(t, t.A);
  t.run(1.2);
  expect(t.wires.sliding(t.A)).toBe(false);
  t.run(1.5);
  expect(t.A.feet.y).toBeLessThan(0.5);
  const x0 = t.A.feet.x;
  expect(x0).toBeLessThanOrEqual(13 - 0.35 + 0.05);
  t.A.intent.moveZ = -1;
  t.run(0.5);
  expect(t.A.feet.x).toBeLessThan(x0 - 1);
});
