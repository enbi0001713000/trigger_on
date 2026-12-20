import { expect, test } from 'vitest';
import { TRAINING_DUMMIES, TRAINING_PLAYER } from '../../src/data/training';
import { emptyIntent } from '../../src/core/types';
import { DEFAULT_RULES } from '../../src/data/rules';
import type { MatchEvent } from '../../src/sim/match';
import { dist2D, knockOut, makeTraining, stepFor } from './helpers';

const T = 120000;

test('training: the player and dummies stand at the layout, with no AI', async () => {
  const sim = await makeTraining();
  stepFor(sim, 0.5);
  expect(sim.combatants.length).toBe(1 + TRAINING_DUMMIES.length);
  expect(sim.plan).toBeNull();
  const p = sim.player()!;
  expect(dist2D(p.feet, TRAINING_PLAYER.feet)).toBeLessThan(0.5);
  TRAINING_DUMMIES.forEach((d, i) => {
    const c = sim.combatants[i + 1];
    expect(c.team).toBe('red');
    expect(sim.skillOf(c.id)).toBeNull();
    if (d.kind !== 'mover') {
      expect(dist2D(c.feet, d.feet)).toBeLessThan(0.5);
      expect(Math.abs(c.feet.y - d.feet.y)).toBeLessThan(0.5);
    }
  });
}, T);

test('training never ends, even past the time limit', async () => {
  const sim = await makeTraining(undefined, { ...DEFAULT_RULES, timeLimit: 5 });
  stepFor(sim, 7);
  expect(sim.result).toBeNull();
}, T);

test('a knocked-out dummy is back at its spot 3 s later as a fresh combatant, with a respawn event', async () => {
  const sim = await makeTraining();
  const ev: MatchEvent[] = [];
  sim.on((e) => ev.push(e));
  const old = sim.combatants[1];
  knockOut(sim, old, 'blue');
  stepFor(sim, 2.9);
  expect(sim.combatants[1]).toBe(old);
  expect(old.isOut).toBe(true);
  stepFor(sim, 0.2);
  const fresh = sim.combatants[1];
  expect(fresh).not.toBe(old);
  expect(fresh.id).toBe(old.id);
  expect(fresh.isOut).toBe(false);
  expect(fresh.body.gauge).toBe(fresh.body.maxGauge);
  expect(dist2D(fresh.feet, TRAINING_DUMMIES[0].feet)).toBeLessThan(0.5);
  const r = ev.find((e) => e.type === 'respawn');
  expect(r?.type === 'respawn' && r.old === old && r.fresh === fresh).toBe(true);
  // It can go out again and come back again.
  knockOut(sim, fresh, 'blue');
  stepFor(sim, 3.2);
  expect(sim.combatants[1]).not.toBe(fresh);
  expect(sim.combatants[1].isOut).toBe(false);
}, T);

test('the shield dummy keeps its shield up', async () => {
  const sim = await makeTraining();
  stepFor(sim, 1);
  const i = TRAINING_DUMMIES.findIndex((d) => d.kind === 'shield');
  expect(sim.support.shieldActive(sim.combatants[i + 1], sim.time)).toBe(true);
}, T);

test('movers walk back and forth across their span', async () => {
  const sim = await makeTraining();
  TRAINING_DUMMIES.forEach((d, i) => {
    if (d.kind !== 'mover') return;
    const c = sim.combatants[i + 1];
    const zs: number[] = [];
    for (let k = 0; k < 16; k++) {
      stepFor(sim, 0.5);
      zs.push(c.feet.z);
      expect(Math.abs(c.feet.z - d.feet.z)).toBeLessThan(d.span! / 2 + 1);
      expect(Math.abs(c.feet.x - d.feet.x)).toBeLessThan(1);
    }
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(d.span! - 2);
  });
}, T);

test("the player's gauge is refilled every 5 s", async () => {
  const sim = await makeTraining();
  const p = sim.player()!;
  p.body.gauge = 20;
  stepFor(sim, 5.1);
  expect(p.body.gauge).toBe(p.body.maxGauge);
}, T);

test('a round in flight at a respawning dummy does not throw and can hit the fresh one', async () => {
  const sim = await makeTraining({ right: ['straightShot', null, null, null], left: [null, null, null, null] });
  const p = sim.player()!;
  const target = sim.combatants[1]; // 10 m away
  const aim = () => {
    const t = sim.combatants[1].chest;
    const e = p.eye;
    const yaw = Math.atan2(t.x - e.x, t.z - e.z);
    const pitch = Math.atan2(t.y - e.y, Math.hypot(t.x - e.x, t.z - e.z));
    sim.setPlayerIntent({ ...emptyIntent(), yaw, pitch, useRight: true });
  };
  stepFor(sim, 0.4); // switch-in and settle
  aim();
  sim.tick(1 / 60);
  sim.setPlayerIntent({ ...emptyIntent(), yaw: p.yaw, pitch: p.pitch });
  knockOut(sim, target, 'blue');
  expect(() => stepFor(sim, 3.5)).not.toThrow();
  const fresh = sim.combatants[1];
  expect(fresh).not.toBe(target);
  aim();
  sim.tick(1 / 60);
  sim.setPlayerIntent({ ...emptyIntent(), yaw: p.yaw, pitch: p.pitch });
  stepFor(sim, 0.5);
  expect(fresh.body.gauge).toBeLessThan(fresh.body.maxGauge);
}, T);

test("the player's split comes from the intent", async () => {
  const sim = await makeTraining();
  const p = sim.player()!;
  expect(p.split).toBe(4);
  sim.setPlayerIntent({ ...emptyIntent(), yaw: p.yaw, split: 8 });
  sim.tick(1 / 60);
  expect(p.split).toBe(8);
}, T);

test('the match loop strings wires, grabs once per F press, and frees wires on dispose', async () => {
  const m = await makeTraining({ right: [null, null, null, null], left: ['wire', null, null, null] });
  const me = m.player()!;
  const aim = (p: { x: number; y: number; z: number }) => {
    const e = me.eye;
    return { yaw: Math.atan2(p.x - e.x, p.z - e.z), pitch: Math.atan2(p.y - e.y, Math.hypot(p.x - e.x, p.z - e.z)) };
  };
  const press = (p: { x: number; y: number; z: number }) => {
    m.setPlayerIntent({ ...emptyIntent(), ...aim(p) }); // turn first: gear fires along last tick's facing
    stepFor(m, 0.05);
    m.setPlayerIntent({ ...emptyIntent(), ...aim(p), useLeft: true });
    stepFor(m, 1 / 60);
    m.setPlayerIntent({ ...emptyIntent(), ...aim(p) });
    stepFor(m, 0.05);
  };
  press({ x: -20, y: 3, z: 32 }); // the 6 m box
  press({ x: -10, y: 3, z: 32 }); // the 10 m box
  expect(m.wires.wires).toHaveLength(1);
  const w = m.wires.wires[0];
  me.teleport({ x: (w.a.x + w.b.x) / 2, y: 0, z: (w.a.z + w.b.z) / 2 });
  m.setPlayerIntent({ ...emptyIntent(), yaw: Math.PI / 2, grab: true });
  stepFor(m, 2 / 60); // one frame, two ticks: grabs once, does not let go again
  expect(m.wires.sliding(me)).toBe(true);
  expect(() => m.dispose()).not.toThrow();
});
