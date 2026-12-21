import { describe, expect, test } from 'vitest';
import { EffectsView } from '../../src/view/effectsView';
import { makeMatch, makeTraining } from '../sim/helpers';
import { ShoulderCamera } from '../../src/view/camera';

describe('EffectsView', () => {
  test('draws projectiles, flashes, shields and pads, and drops them when they end', async () => {
    const sim = await makeMatch({ seed: 3 });
    const fx = new EffectsView(sim.world.scene, sim);
    const [a] = sim.combatants;
    sim.combat.projectiles.push({
      id: 1, owner: a, gear: 'straightShot', pos: a.chest, vel: { x: 0, y: 0, z: 30 }, travelled: 0, targetId: null, alive: true, damage: 8, gravity: 0, range: 90,
    });
    sim.combat.flashes.push({ from: a.eye, to: { x: a.eye.x, y: a.eye.y, z: a.eye.z + 4 }, time: sim.time, gear: 'lance' });
    sim.support.pads.push({ id: 1, team: a.team, pos: a.feet, expiresAt: sim.time + 10 });
    sim.support.handleUse(a, 'left', false, true, sim.time); // blue-1 holds the shield in the left hand
    fx.update();
    expect(fx.counts()).toEqual({ projectiles: 1, flashes: 1, shields: 1, pads: 1 });
    expect(fx.streakLength(1)).toBeCloseTo(0, 3); // nothing travelled yet
    sim.combat.projectiles[0].travelled = 40;
    fx.update();
    expect(fx.streakLength(1)).toBeCloseTo(2.5, 3); // capped, whatever the frame rate

    sim.combat.projectiles.length = 0;
    sim.support.pads.length = 0;
    sim.support.handleUse(a, 'left', false, false, sim.time);
    sim.time += 0.2; // past the flash's 0.15s
    fx.update();
    expect(fx.counts()).toEqual({ projectiles: 0, flashes: 0, shields: 0, pads: 0 });
  });
});

describe('sniper tracer', () => {
  test('a sniper round draws a 3 m tracer behind it', async () => {
    const sim = await makeMatch({ seed: 3 });
    const fx = new EffectsView(sim.world.scene, sim);
    const [a] = sim.combatants;
    sim.combat.projectiles.push({
      id: 7, owner: a, gear: 'sniperRifle', pos: a.chest, vel: { x: 0, y: 0, z: 400 }, travelled: 40, targetId: null, alive: true, damage: 60, gravity: 0, range: 400,
    });
    fx.update();
    expect(fx.streakLength(7)).toBeCloseTo(3, 3);
  });
});

describe('arc aim line', () => {
  test('with a view offset the guide lands where the crosshair points', async () => {
    const sim = await makeTraining({ right: ['arcShot', 'straightShot'], left: ['shield'] });
    const fx = new EffectsView(sim.world.scene, sim);
    const cam = new ShoulderCamera(sim.world.scene, sim.world);
    const me = sim.player()!;
    me.yaw = Math.PI / 2;
    me.pitch = -0.12; // a little down: the crosshair is on the ground some 16 m ahead
    me.intent.viewOffset = cam.viewOffset(me, me.yaw, me.pitch, false);
    fx.updateAim(me);
    const point = sim.combat.aimPoint(me, sim.combatants);
    expect(point.y).toBeLessThan(0.5);
    const land = fx.aimLanding()!;
    expect(Math.hypot(land.x - point.x, land.z - point.z)).toBeLessThan(1);
  });

  test('shows only while the player holds a usable arc shot, and lands where the path meets the world', async () => {
    const sim = await makeTraining({ right: ['arcShot', 'straightShot'], left: ['shield'] });
    const fx = new EffectsView(sim.world.scene, sim);
    const me = sim.player()!;
    me.pitch = 0.3;
    fx.updateAim(me);
    expect(fx.aimLanding()).not.toBeNull();
    const land = fx.aimLanding()!;
    expect(land.y).toBeLessThan(1); // the open ground east of the start
    expect(land.x).toBeGreaterThan(me.feet.x + 10);

    me.hands.right.active = 1; // straight shot drawn
    fx.updateAim(me);
    expect(fx.aimLanding()).toBeNull();

    me.hands.right.active = 0;
    fx.updateAim(null); // spectating, or no player
    expect(fx.aimLanding()).toBeNull();
  });
});

describe('blast effect', () => {
  test('draws a growing, fading sphere per blast and drops it when the blast is pruned', async () => {
    const sim = await makeMatch({ seed: 3 });
    const fx = new EffectsView(sim.world.scene, sim);
    sim.combat.blasts.push({ pos: { x: 0, y: 1, z: 0 }, r: 2, time: sim.time });
    fx.update();
    expect(fx.blastCount()).toBe(1);
    const early = fx.blastLook(0)!;
    sim.time += 0.2;
    fx.update();
    const late = fx.blastLook(0)!;
    expect(late.size).toBeGreaterThan(early.size);
    expect(late.size).toBeLessThanOrEqual(4.0001); // the diameter never exceeds the blast's reach
    expect(late.visibility).toBeLessThan(early.visibility);
    sim.combat.blasts.length = 0;
    fx.update();
    expect(fx.blastCount()).toBe(0);
  });
});

describe('wires', () => {
  test('draws each wire as a line and a marker at a pending anchor, and drops them when gone', async () => {
    const sim = await makeTraining({ right: [null, null, null, null], left: ['wire', null, null, null] });
    const fx = new EffectsView(sim.world.scene, sim);
    const me = sim.player()!;
    sim.wires.wires.push({ id: 99, ownerId: me.id, team: me.team, a: { x: 0, y: 5, z: 0 }, b: { x: 10, y: 5, z: 0 } });
    // Aim at the 6 m box and press once: a pending anchor.
    const p = { x: -20, y: 3, z: 32 };
    const e = me.eye;
    me.yaw = Math.atan2(p.x - e.x, p.z - e.z);
    me.pitch = Math.atan2(p.y - e.y, Math.hypot(p.x - e.x, p.z - e.z));
    sim.wires.handleUse(me, 'left', true, sim.time);
    expect(sim.wires.pending(me)).not.toBeNull();
    fx.update();
    expect(fx.wireCounts()).toEqual({ wires: 1, markers: 1 });
    sim.wires.wires.length = 0;
    sim.wires.removeOwnedBy(me.id); // clears the pending anchor
    fx.update();
    expect(fx.wireCounts()).toEqual({ wires: 0, markers: 0 });
  });
});

describe('thrown dagger', () => {
  test('a thrown dagger flies as a short blade tumbling end over end in its line of flight; a shot stays a ball', async () => {
    const sim = await makeMatch({ seed: 3 });
    const fx = new EffectsView(sim.world.scene, sim);
    const [a] = sim.combatants;
    sim.combat.projectiles.push(
      { id: 11, owner: a, gear: 'throwDagger', pos: a.chest, vel: { x: 0, y: 0, z: 60 }, travelled: 0, targetId: null, alive: true, damage: 25, gravity: 3, range: 40 },
      { id: 12, owner: a, gear: 'straightShot', pos: a.chest, vel: { x: 0, y: 0, z: 30 }, travelled: 0, targetId: null, alive: true, damage: 8, gravity: 0, range: 90 },
    );
    fx.update();
    const start = fx.shotLook(11)!;
    expect(start.kind).toBe('blade');
    expect(start.axis.y).toBeCloseTo(1, 3); // upright as it leaves the hand: its whole length shows from behind
    expect(start.width.x ** 2).toBeCloseTo(1, 3); // its flat faces sideways, so its width shows from behind too
    expect(fx.shotLook(12)!.kind).toBe('ball');

    // It turns as it travels, always within the upright plane of its flight.
    sim.combat.projectiles[0].travelled = 3;
    fx.update();
    const later = fx.shotLook(11)!;
    expect(Math.abs(later.axis.z)).toBeGreaterThan(0.5);
    expect(later.axis.x).toBeCloseTo(0, 3);
    sim.combat.projectiles[0].travelled = 40;
    fx.update();
    expect(fx.streakLength(11)).toBeLessThanOrEqual(1); // a short trail, not a shot's long streak

    // Falling and heading east, it still tumbles in its own line of flight.
    sim.combat.projectiles[0].vel = { x: 50, y: -20, z: 0 };
    fx.update();
    expect(fx.shotLook(11)!.axis.z).toBeCloseTo(0, 3);
  });
});
