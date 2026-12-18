import { describe, expect, test } from 'vitest';
import type { CellMaterial } from '@babylonjs/materials/cell/cellMaterial.js';
import { AvatarView } from '../../src/view/avatarView';
import { Combatant } from '../../src/sim/combatant';
import { DEFAULT_RULES } from '../../src/data/rules';
import { makeFlatWorld, TEST_MEMBER } from '../sim/helpers';

async function setup() {
  const world = await makeFlatWorld();
  const c = new Combatant(world, TEST_MEMBER, { x: 3, y: 0, z: 4 }, DEFAULT_RULES);
  let t = 0;
  const view = new AvatarView(world.scene, c, () => t);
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
});
