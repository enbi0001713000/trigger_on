import { describe, expect, test } from 'vitest';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { ShoulderCamera } from '../../src/view/camera';
import { Combatant } from '../../src/sim/combatant';
import { DEFAULT_RULES } from '../../src/data/rules';
import { GEARS } from '../../src/data/gears';
import { forward } from '../../src/core/types';
import { makeTestWorld, TEST_MEMBER } from '../sim/helpers';

async function setup(at: { x: number; z: number }, yaw: number, pitch = 0) {
  const world = await makeTestWorld(); // floor + a 10x8x10 box spanning x 5..15, z −5..5
  const c = new Combatant(world, TEST_MEMBER, { x: at.x, y: 0, z: at.z }, DEFAULT_RULES);
  c.yaw = yaw;
  c.pitch = pitch;
  const cam = new ShoulderCamera(world.scene, world);
  return { world, c, cam };
}

const look = (cam: ShoulderCamera): Vector3 => {
  cam.camera.computeWorldMatrix();
  return cam.camera.getDirection(new Vector3(0, 0, 1));
};

describe('ShoulderCamera', () => {
  test('sits right 0.6, up 1.9 and back 3.2 from the feet in the open', async () => {
    const { c, cam } = await setup({ x: -20, z: 0 }, 0);
    cam.follow(c, false);
    const p = cam.camera.position;
    expect(p.x).toBeCloseTo(-19.4, 2);
    expect(p.y).toBeCloseTo(1.9, 2);
    expect(p.z).toBeCloseTo(-3.2, 2);
    expect(look(cam).z).toBeCloseTo(1, 3);
  });

  test('turns with the member’s yaw', async () => {
    const { c, cam } = await setup({ x: -20, z: 0 }, Math.PI / 2); // facing +x, right is −z
    cam.follow(c, false);
    const p = cam.camera.position;
    expect(p.x).toBeCloseTo(-23.2, 2);
    expect(p.z).toBeCloseTo(-0.6, 2);
  });

  test('pulls in when a wall is behind', async () => {
    const { c, cam } = await setup({ x: 10, z: 8 }, 0); // the box's face is 3m behind, at z = 5
    cam.follow(c, false);
    expect(cam.camera.position.z).toBeGreaterThan(5.05);
    expect(cam.camera.position.z).toBeLessThan(8);
    expect(cam.distance).toBeLessThan(3);
  });

  test('reports its full distance in the open and zero when scoped', async () => {
    const { c, cam } = await setup({ x: -20, z: 0 }, 0);
    cam.follow(c, false);
    expect(cam.distance).toBeCloseTo(Math.hypot(0.6, 3.2), 2);
    cam.follow(c, true);
    expect(cam.distance).toBe(0);
  });

  test('clamps pitch to 70° up and 60° down', async () => {
    const { c, cam } = await setup({ x: -20, z: 0 }, 0, 1.5);
    cam.follow(c, false);
    expect(look(cam).y).toBeCloseTo(Math.sin((70 * Math.PI) / 180), 2);
    c.pitch = -1.5;
    cam.follow(c, false);
    expect(look(cam).y).toBeCloseTo(Math.sin((-60 * Math.PI) / 180), 2);
  });

  test('scoped: first person from the eye with the scope fov', async () => {
    const { c, cam } = await setup({ x: -20, z: 0 }, 0.3, 0.2);
    cam.follow(c, true);
    const eye = c.eye;
    expect(cam.camera.position.x).toBeCloseTo(eye.x, 3);
    expect(cam.camera.position.y).toBeCloseTo(eye.y, 3);
    expect(cam.camera.position.z).toBeCloseTo(eye.z, 3);
    expect(cam.camera.fov).toBeCloseTo(GEARS.sniperRifle.scopeFovRad, 5);
    const f = forward(0.3, 0.2);
    const d = look(cam);
    expect(d.x).toBeCloseTo(f.x, 2);
    expect(d.y).toBeCloseTo(f.y, 2);
    expect(d.z).toBeCloseTo(f.z, 2);
    cam.follow(c, false);
    expect(cam.camera.fov).toBeGreaterThan(0.7);
  });

  test('spectating eases toward the target’s facing instead of snapping', async () => {
    const { c, cam } = await setup({ x: -20, z: 0 }, 0);
    cam.spectate(c);
    c.yaw = Math.PI / 2; // the AI turns sharply
    cam.spectate(c);
    const d1 = look(cam);
    expect(Math.atan2(d1.x, d1.z)).toBeGreaterThan(0.05);
    expect(Math.atan2(d1.x, d1.z)).toBeLessThan(Math.PI / 2 - 0.3);
    for (let i = 0; i < 120; i++) cam.spectate(c);
    expect(Math.atan2(look(cam).x, look(cam).z)).toBeCloseTo(Math.PI / 2, 2);
  });

  test('spectating a new target starts from its own facing', async () => {
    const { world, c, cam } = await setup({ x: -20, z: 0 }, 0);
    cam.spectate(c);
    const other = new Combatant(world, { ...TEST_MEMBER, id: 'blue-2' }, { x: -30, y: 0, z: 10 }, DEFAULT_RULES);
    other.yaw = -Math.PI / 2;
    cam.spectate(other);
    expect(Math.atan2(look(cam).x, look(cam).z)).toBeCloseTo(-Math.PI / 2, 2);
  });
});

describe('viewOffset', () => {
  const offsetOf = (cam: ShoulderCamera, c: Combatant) => {
    const p = cam.camera.position;
    const e = c.eye;
    return { x: p.x - e.x, y: p.y - e.y, z: p.z - e.z };
  };

  test('is the camera position less the eye, for the yaw and pitch it is given', async () => {
    const { c, cam } = await setup({ x: -20, z: 0 }, Math.PI / 2, -0.2);
    cam.follow(c, false);
    const want = offsetOf(cam, c);
    const got = cam.viewOffset(c, Math.PI / 2, -0.2, false);
    expect(got.x).toBeCloseTo(want.x, 6);
    expect(got.y).toBeCloseTo(want.y, 6);
    expect(got.z).toBeCloseTo(want.z, 6);
    const level = cam.viewOffset(c, Math.PI / 2, 0, false); // facing +x, right is −z
    expect(level.x).toBeCloseTo(-3.2, 6);
    expect(level.y).toBeCloseTo(0.3, 6);
    expect(level.z).toBeCloseTo(-0.6, 6);
  });

  test('is pulled in by a wall like the camera', async () => {
    const { c, cam } = await setup({ x: 10, z: 8 }, 0);
    cam.follow(c, false);
    const want = offsetOf(cam, c);
    const got = cam.viewOffset(c, 0, 0, false);
    expect(got.z).toBeCloseTo(want.z, 6);
    expect(got.z).toBeGreaterThan(-3);
  });

  test('is zero when scoped', async () => {
    const { c, cam } = await setup({ x: -20, z: 0 }, 0);
    expect(cam.viewOffset(c, 0.3, 0.1, true)).toEqual({ x: 0, y: 0, z: 0 });
  });
});
