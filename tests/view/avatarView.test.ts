import { describe, expect, test } from 'vitest';
import type { CellMaterial } from '@babylonjs/materials/cell/cellMaterial.js';
import { AvatarView } from '../../src/view/avatarView';
import { Combatant } from '../../src/sim/combatant';
import { DEFAULT_RULES } from '../../src/data/rules';
import { GEARS } from '../../src/data/gears';
import type { Hand } from '../../src/core/types';
import type { Loadout } from '../../src/core/loadout';
import { makeFlatWorld, TEST_MEMBER } from '../sim/helpers';

async function setup(loadout = TEST_MEMBER.loadout, armed?: (hand: Hand) => boolean) {
  const world = await makeFlatWorld();
  const c = new Combatant(world, { ...TEST_MEMBER, loadout }, { x: 3, y: 0, z: 4 }, DEFAULT_RULES);
  let t = 0;
  const view = new AvatarView(world.scene, c, () => t, armed);
  return { c, view, setTime: (s: number) => (t = s) };
}

describe('AvatarView', () => {
  test('stands at the feet in the team colour', async () => {
    const { view } = await setup();
    view.update();
    expect(view.root.position.x).toBeCloseTo(3, 3);
    expect(view.root.position.z).toBeCloseTo(4, 3);
    expect((view.parts.torso.material as CellMaterial).diffuseColor.toHexString()).toBe('#2F5FD0');
  });

  test('hides a lost limb and keeps the rest', async () => {
    const { c, view } = await setup();
    c.body.limbs.armR.lost = true;
    view.update();
    expect(view.parts.armR.isEnabled()).toBe(false);
    expect(view.parts.armL.isEnabled()).toBe(true);
  });

  test('fades for a close camera and hides at zero', async () => {
    const { view } = await setup();
    view.setOpacity(0.4);
    expect(view.parts.torso.visibility).toBeCloseTo(0.4);
    expect(view.parts.torso.renderOutline).toBe(false);
    view.setOpacity(0);
    expect(view.parts.head.visibility).toBe(0);
    view.setOpacity(1);
    expect(view.parts.armL.visibility).toBe(1);
    expect(view.parts.armL.renderOutline).toBe(true);
  });

  test('on out: a light pillar for 0.6s, then nothing left', async () => {
    const { c, view, setTime } = await setup();
    setTime(10);
    c.body.out = true;
    view.update();
    expect(view.pillar?.isEnabled()).toBe(true);
    expect(view.parts.torso.isEnabled()).toBe(false);
    setTime(10.5);
    view.update();
    expect(view.pillar).not.toBeNull();
    setTime(10.61);
    view.update();
    expect(view.pillar).toBeNull();
    expect(view.root.isDisposed()).toBe(true);
  });

  test('draws the blade in the hand that holds it', async () => {
    const { view } = await setup();
    view.update();
    expect(view.blades.right.isEnabled()).toBe(true);
    expect(view.blades.left.isEnabled()).toBe(false);
  });

  test('hides the blade while switching and with the arm lost', async () => {
    const { c, view, setTime } = await setup();
    c.hands.right.switchingUntil = 0.3;
    setTime(0.1);
    view.update();
    expect(view.blades.right.isEnabled()).toBe(false);
    setTime(0.4);
    view.update();
    expect(view.blades.right.isEnabled()).toBe(true);
    c.body.limbs.armR.lost = true;
    view.update();
    expect(view.blades.right.isEnabled()).toBe(false);
  });

  test('a swing sweeps the arm across', async () => {
    const { c, view, setTime } = await setup();
    c.hands.right.readyAt = 1 + GEARS.blade.cooldown; // swung at t = 1
    setTime(1.02);
    view.update();
    expect(view.pivots.armR.rotation.y).toBeGreaterThan(0);
    setTime(1.22);
    view.update();
    expect(view.pivots.armR.rotation.y).toBeLessThan(0);
    setTime(2);
    view.update();
    expect(view.pivots.armR.rotation.y).toBe(0);
  });

  test('on out: a drawn blade goes with the figure, not left in the pillar', async () => {
    const { c, view, setTime } = await setup();
    view.update();
    expect(view.blades.right.isEnabled()).toBe(true);
    setTime(10);
    c.body.out = true;
    view.update();
    expect(view.pillar?.isEnabled()).toBe(true);
    expect(view.blades.right.isEnabled()).toBe(false);
  });

  test('blades fade with the figure', async () => {
    const { view } = await setup();
    view.update();
    view.setOpacity(0.4);
    expect(view.blades.right.visibility).toBeCloseTo(0.4);
  });

  test('a drawn lance is longer than a blade, and a dagger shorter', async () => {
    const pad = (g: 'blade' | 'lance' | 'throwDagger') => ({ right: [g, null, null, null], left: [null, null, null, null] });
    const lengths: number[] = [];
    for (const g of ['blade', 'throwDagger'] as const) {
      const { view } = await setup(pad(g));
      view.update();
      expect(view.blades.right.isEnabled()).toBe(true);
      lengths.push(view.bladeLength('right'));
    }
    expect(lengths[0]).toBeCloseTo(0.9);
    expect(lengths[1]).toBeCloseTo(0.45);
    const { view } = await setup(pad('lance'));
    view.update();
    const { tip, butt } = view.spearEnds('right');
    expect(Math.hypot(tip.x - butt.x, tip.y - butt.y, tip.z - butt.z)).toBeCloseTo(1.8, 2);
  });
});

describe('cloak view', () => {
  test('a cloaked member is nearly invisible to others and half-visible when watched', async () => {
    const { c, view } = await setup();
    c.cloaked = true;
    view.setCloakView(false);
    expect(view.parts.torso.visibility).toBeCloseTo(0.12);
    expect(view.parts.torso.renderOutline).toBe(false);
    view.setCloakView(true);
    expect(view.parts.torso.visibility).toBeCloseTo(0.5);
    view.setOpacity(0.3); // a close camera fades it further
    expect(view.parts.torso.visibility).toBeCloseTo(0.3);
    view.setOpacity(1);
    c.cloaked = false;
    view.setCloakView(true);
    expect(view.parts.torso.visibility).toBe(1);
    expect(view.parts.torso.renderOutline).toBe(true);
  });
});

describe('dagger throw', () => {
  const dagger = { right: ['throwDagger', null, null, null], left: [null, null, null, null] } as const;
  const loadout = { right: [...dagger.right], left: [...dagger.left] };

  test('an armed dagger winds the arm up over the head and back', async () => {
    let armed = true;
    const { view } = await setup(loadout, (h) => armed && h === 'right');
    view.update();
    expect(view.pivots.armR.rotation.x).toBeLessThan(-Math.PI); // past straight up, so behind the head
    expect(view.pivots.armR.rotation.y).toBe(0);
    expect(view.blades.right.isEnabled()).toBe(true);
    armed = false;
    view.update();
    expect(view.pivots.armR.rotation.x).toBeGreaterThan(-1); // back to the low hold
  });

  test('a throw swings the arm down forward and hides the dagger for 0.3 s', async () => {
    const { c, view, setTime } = await setup(loadout);
    c.thrownAt.right = 1;
    c.hands.right.readyAt = 1 + GEARS.throwDagger.cooldown;
    setTime(1.05);
    view.update();
    expect(view.pivots.armR.rotation.x).toBeLessThan(-2);
    expect(view.pivots.armR.rotation.y).toBe(0);
    expect(view.blades.right.isEnabled()).toBe(false);
    setTime(1.2);
    view.update();
    expect(view.pivots.armR.rotation.x).toBeGreaterThan(-1.6);
    expect(view.pivots.armR.rotation.x).toBeLessThan(-0.8);
    expect(view.pivots.armR.rotation.y).toBe(0);
    setTime(1.1);
    view.update();
    expect(view.blades.right.isEnabled()).toBe(false);
    setTime(1.4);
    view.update();
    expect(view.blades.right.isEnabled()).toBe(true);
  });

  test('a slash after a throw sweeps sideways', async () => {
    const { c, view, setTime } = await setup(loadout);
    c.thrownAt.right = 0;
    c.hands.right.readyAt = 2 + GEARS.throwDagger.cooldown; // slashed at t = 2
    setTime(2.02);
    view.update();
    expect(view.pivots.armR.rotation.y).toBeGreaterThan(0);
    expect(view.blades.right.isEnabled()).toBe(true);
  });
});

describe('lance', () => {
  const lance = (): Loadout => ({ right: ['lance', null, null, null], left: [null, null, null, null] });

  test('a drawn lance is a spear held out beside the body, pointing forward with its tip raised, not the blade box', async () => {
    const { view } = await setup(lance());
    view.update();
    expect(view.blades.right.isEnabled()).toBe(false);
    expect(view.spears.right.isEnabled()).toBe(true);
    expect(view.spears.left.isEnabled()).toBe(false);
    const { tip, butt } = view.spearEnds('right');
    // The figure stands at (3, 0, 4) facing +z; the right shoulder is at x = 3.3, z = 4. Seen from the camera behind
    // the right shoulder, a spear in line with the arm, or in front of the body, hides behind them.
    expect(tip.z - 4).toBeGreaterThan(1.2);
    expect(tip.z - butt.z).toBeGreaterThan(5 * Math.abs(tip.x - butt.x)); // straight forward
    expect(tip.y - butt.y).toBeGreaterThan(0.2); // tip raised
    expect(tip.y - butt.y).toBeLessThan(0.9);
    expect(Math.min(tip.x, butt.x)).toBeGreaterThan(3.3 + 0.15); // out beside the arm
  });

  test('a thrust pushes the spear straight forward and back, never sideways', async () => {
    const { c, view, setTime } = await setup(lance());
    view.update();
    const rest = view.spearEnds('right').tip;
    c.hands.right.readyAt = 1 + GEARS.lance.cooldown; // thrust at t = 1
    setTime(1.125);
    view.update();
    const mid = view.spearEnds('right');
    expect(mid.tip.z).toBeGreaterThan(rest.z + 0.3);
    expect(Math.abs(mid.tip.x - rest.x)).toBeLessThan(0.15);
    expect(Math.abs(mid.tip.y - mid.butt.y)).toBeLessThan(0.1); // levelled at full reach
    expect(view.pivots.armR.rotation.y).toBe(0);
    setTime(2);
    view.update();
    const back = view.spearEnds('right').tip;
    expect(back.z).toBeCloseTo(rest.z, 3);
    expect(back.y).toBeCloseTo(rest.y, 3);
  });

  test('the spear hides while switching, with the arm lost, and on out', async () => {
    const { c, view, setTime } = await setup(lance());
    c.hands.right.switchingUntil = 0.3;
    setTime(0.1);
    view.update();
    expect(view.spears.right.isEnabled()).toBe(false);
    setTime(0.4);
    view.update();
    expect(view.spears.right.isEnabled()).toBe(true);
    c.body.limbs.armR.lost = true;
    view.update();
    expect(view.spears.right.isEnabled()).toBe(false);
    c.body.limbs.armR.lost = false;
    view.update();
    expect(view.spears.right.isEnabled()).toBe(true);
    setTime(10);
    c.body.out = true;
    view.update();
    expect(view.spears.right.isEnabled()).toBe(false);
  });

  test('the spear fades with the figure', async () => {
    const { view } = await setup(lance());
    view.update();
    view.setOpacity(0.4);
    const meshes = view.spears.right.getChildMeshes();
    expect(meshes.length).toBeGreaterThan(1);
    for (const m of meshes) expect(m.visibility).toBeCloseTo(0.4);
  });
});
