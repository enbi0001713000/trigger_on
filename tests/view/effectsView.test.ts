import { describe, expect, test } from 'vitest';
import { EffectsView } from '../../src/view/effectsView';
import { makeMatch, makeTraining } from '../sim/helpers';

describe('EffectsView', () => {
  test('draws projectiles, flashes, shields and pads, and drops them when they end', async () => {
    const sim = await makeMatch({ seed: 3 });
    const fx = new EffectsView(sim.world.scene, sim);
    const [a] = sim.combatants;
    sim.combat.projectiles.push({
      id: 1, owner: a, gear: 'straightShot', pos: a.chest, vel: { x: 0, y: 0, z: 30 }, travelled: 0, targetId: null, alive: true, damage: 8, gravity: 0, range: 90,
    });
    sim.combat.flashes.push({ from: a.eye, to: { x: a.eye.x, y: a.eye.y, z: a.eye.z + 50 }, time: sim.time, gear: 'sniperRifle' });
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

describe('arc aim line', () => {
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
