import { describe, expect, test } from 'vitest';
import { InputState, MOUSE_SENS, resolveCommand } from '../../src/view/input';

describe('InputState', () => {
  test('WASD maps to local move axes', () => {
    const s = new InputState();
    s.keyDown('KeyW', 0);
    s.keyDown('KeyD', 0);
    const i = s.toIntent(0);
    expect(i.moveZ).toBeCloseTo(Math.SQRT1_2);
    expect(i.moveX).toBeCloseTo(Math.SQRT1_2);
  });

  test('the wheel moves the split 4 → 8 and stops; down goes to 1 and stops', () => {
    const s = new InputState();
    expect(s.toIntent(0).split).toBe(4);
    s.scrollWheel(-100);
    expect(s.toIntent(0).split).toBe(8);
    s.scrollWheel(-100);
    expect(s.toIntent(0).split).toBe(8);
    s.scrollWheel(100);
    s.scrollWheel(100);
    s.scrollWheel(100);
    expect(s.toIntent(0).split).toBe(1);
    s.scrollWheel(100);
    expect(s.toIntent(0).split).toBe(1);
    s.scrollWheel(0);
    expect(s.toIntent(0).split).toBe(1);
  });

  test('mouse moves yaw and clamps pitch', () => {
    const s = new InputState();
    s.mouseMove(400, -10000);
    expect(s.yaw).toBeCloseTo(1.0);
    expect(s.pitch).toBeCloseTo((70 * Math.PI) / 180);
    expect(MOUSE_SENS).toBe(0.0025);
  });

  test('tap E cycles, hold E + 3 selects slot index 2', () => {
    const s = new InputState();
    s.keyDown('KeyE', 0);
    s.keyUp('KeyE', 0.1);
    expect(s.toIntent(0.1).switchRight).toBe(-1);
    expect(s.toIntent(0.2).switchRight).toBe(null);
    s.keyDown('KeyE', 1.0);
    s.keyDown('Digit3', 1.3);
    expect(s.toIntent(1.3).switchRight).toBe(2);
    s.keyUp('KeyE', 1.4);
    expect(s.toIntent(1.4).switchRight).toBe(null);
  });

  test('C wheel: mouse right then release gives move', () => {
    const s = new InputState();
    s.keyDown('KeyC', 0);
    expect(s.wheelOpen).toBe(true);
    s.mouseMove(60, 0);
    s.keyUp('KeyC', 0.5);
    expect(s.consumeCommand()).toBe('move');
    expect(s.consumeCommand()).toBe(null);
  });

  test('mouse moves while the wheel is open do not turn the camera', () => {
    const s = new InputState();
    s.keyDown('KeyC', 0);
    s.mouseMove(300, 0);
    expect(s.yaw).toBe(0);
  });

  test('clear releases held keys and buttons (focus loss)', () => {
    const s = new InputState();
    s.keyDown('KeyW', 0);
    s.mouseDown(0);
    s.clear();
    const i = s.toIntent(0);
    expect(i.moveZ).toBe(0);
    expect(i.useRight).toBe(false);
  });

  // Beyond the brief's six: the rest of the key map and the wheel's other directions.
  test('Space jumps, Shift dashes, buttons use the hands', () => {
    const s = new InputState();
    s.keyDown('Space', 0);
    s.keyDown('ShiftLeft', 0);
    s.mouseDown(0);
    s.mouseDown(2);
    expect(s.toIntent(0)).toMatchObject({ jump: true, dash: true, useRight: true, useLeft: true });
  });

  test('Q tap cycles the left hand; a key repeat does not restart the hold', () => {
    const s = new InputState();
    s.keyDown('KeyQ', 0);
    s.keyDown('KeyQ', 0.2); // auto-repeat
    s.keyDown('Digit2', 0.3);
    expect(s.toIntent(0.3).switchLeft).toBe(1);
  });

  test('a long E hold without a number does not switch', () => {
    const s = new InputState();
    s.keyDown('KeyE', 0);
    s.keyUp('KeyE', 0.6);
    expect(s.toIntent(0.6).switchRight).toBe(null);
  });

  test('wheel directions: up regroup, down focus, left free; no movement picks nothing', () => {
    const pick = (dx: number, dy: number) => {
      const s = new InputState();
      s.keyDown('KeyC', 0);
      s.mouseMove(dx, dy);
      s.keyUp('KeyC', 0.3);
      return s.consumeCommand();
    };
    expect(pick(0, -60)).toBe('regroup');
    expect(pick(0, 60)).toBe('focus');
    expect(pick(-60, 0)).toBe('free');
    expect(pick(2, 1)).toBe(null);
  });

  test('right click toggles the scope while a two-handed gear is ready', () => {
    const s = new InputState();
    s.scopeAvailable = true;
    s.mouseDown(2);
    expect(s.scoped).toBe(true);
    expect(s.toIntent(0).useLeft).toBe(false);
    s.mouseUp(2);
    s.mouseDown(2);
    expect(s.scoped).toBe(false);
    s.scopeAvailable = false;
    s.mouseDown(2);
    expect(s.scoped).toBe(false);
  });
});

describe('resolveCommand', () => {
  const setup = async () => {
    const { makeTestWorld, TEST_MEMBER } = await import('../sim/helpers');
    const { Combatant } = await import('../../src/sim/combatant');
    const { DEFAULT_RULES } = await import('../../src/data/rules');
    const world = await makeTestWorld(); // floor + a 10x8x10 box spanning x 5..15, z −5..5
    const mk = (id: string, team: 'blue' | 'red', x: number, z: number) =>
      new Combatant(world, { ...TEST_MEMBER, id, team }, { x, y: 0, z }, DEFAULT_RULES);
    return { world, mk };
  };

  test('regroup and free need no target', async () => {
    const { world, mk } = await setup();
    const me = mk('blue-1', 'blue', -20, -20);
    const ctx = { world, from: me.eye, dir: { x: 0, y: 0, z: 1 }, self: me, all: [me] };
    expect(resolveCommand('regroup', ctx)).toEqual({ kind: 'regroup' });
    expect(resolveCommand('free', ctx)).toEqual({ kind: 'free' });
  });

  test('move: the walkable point where the aim meets the ground', async () => {
    const { world, mk } = await setup();
    const me = mk('blue-1', 'blue', -20, -20);
    const from = me.eye; // 1.6m up, looking 20° down along +z: meets the floor ~4.4m ahead
    const p = Math.sin((-20 * Math.PI) / 180);
    const c = Math.cos((-20 * Math.PI) / 180);
    const order = resolveCommand('move', { world, from, dir: { x: 0, y: p, z: c }, self: me, all: [me] });
    expect(order?.kind).toBe('move');
    const pt = (order as { point: { x: number; y: number; z: number } }).point;
    expect(pt.x).toBeCloseTo(-20, 0);
    expect(pt.z).toBeGreaterThan(-16.5);
    expect(pt.z).toBeLessThan(-14.5);
    expect(Math.abs(pt.y)).toBeLessThan(0.6);
  });

  test('move: no order when the aim meets nothing', async () => {
    const { world, mk } = await setup();
    const me = mk('blue-1', 'blue', -20, -20);
    expect(resolveCommand('move', { world, from: me.eye, dir: { x: 0, y: 1, z: 0 }, self: me, all: [me] })).toBeNull();
  });

  test('focus: the nearest visible enemy within 5° of the aim', async () => {
    const { world, mk } = await setup();
    const me = mk('blue-1', 'blue', -20, -20);
    const ally = mk('blue-2', 'blue', -20, -10); // in line, but a teammate
    const near = mk('red-1', 'red', -19.5, 0); // ~1.4° off the aim, 20m
    const far = mk('red-2', 'red', -20, 20); // dead centre, 40m
    const wide = mk('red-3', 'red', -16, -5); // ~15° off, 15.5m
    const dir = { x: 0, y: 0, z: 1 };
    const all = [me, ally, near, far, wide];
    expect(resolveCommand('focus', { world, from: me.eye, dir, self: me, all })).toEqual({ kind: 'focus', targetId: 'red-1' });
    near.body.out = true;
    expect(resolveCommand('focus', { world, from: me.eye, dir, self: me, all })).toEqual({ kind: 'focus', targetId: 'red-2' });
  });

  test('focus: an enemy behind a wall is not picked, and none gives no order', async () => {
    const { world, mk } = await setup();
    const me = mk('blue-1', 'blue', 10, -20);
    const hidden = mk('red-1', 'red', 10, 20); // behind the box
    const all = [me, hidden];
    expect(resolveCommand('focus', { world, from: me.eye, dir: { x: 0, y: 0, z: 1 }, self: me, all })).toBeNull();
  });
});

describe('grab key', () => {
  test('F sets grab for one frame', () => {
    const s = new InputState();
    expect(s.toIntent(0).grab).toBe(false);
    s.keyDown('KeyF', 0);
    expect(s.toIntent(0).grab).toBe(true);
    expect(s.toIntent(0).grab).toBe(false); // held, but only the press grabs
    s.keyUp('KeyF', 0);
    s.keyDown('KeyF', 0);
    expect(s.toIntent(0).grab).toBe(true);
  });
});
