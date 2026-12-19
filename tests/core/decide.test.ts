import { expect, test } from 'vitest';
import { chooseGear, chooseSplit, decide, type DecisionInput } from '../../src/sim/ai/decide';
import type { Loadout } from '../../src/core/loadout';
import type { Order } from '../../src/core/types';

const base: DecisionInput = {
  gaugeRatio: 1,
  visibleEnemies: [],
  order: { kind: 'free' },
  focusLastKnown: null,
  regrouped: true,
  teammatesAlive: 2,
  noise: null,
};

test('engages nearest visible enemy', () => {
  expect(decide({ ...base, visibleEnemies: [{ id: 'a', dist: 40 }, { id: 'b', dist: 12 }] })).toEqual({ mode: 'engage', targetId: 'b' });
});

test('retreats when low on gauge under threat', () => {
  expect(decide({ ...base, gaugeRatio: 0.2, visibleEnemies: [{ id: 'a', dist: 20 }] }).mode).toBe('retreat');
});

test('move order holds unless an enemy is within 30m', () => {
  const o: Order = { kind: 'move', point: { x: 1, y: 0, z: 1 } };
  expect(decide({ ...base, order: o, visibleEnemies: [{ id: 'a', dist: 50 }] }).mode).toBe('holdPoint');
  expect(decide({ ...base, order: o, visibleEnemies: [{ id: 'a', dist: 20 }] })).toEqual({ mode: 'engage', targetId: 'a' });
});

test('focus order chases the target even if others are closer', () => {
  expect(
    decide({ ...base, order: { kind: 'focus', targetId: 'x' }, visibleEnemies: [{ id: 'a', dist: 5 }, { id: 'x', dist: 50 }] }),
  ).toEqual({ mode: 'engage', targetId: 'x' });
  expect(decide({ ...base, order: { kind: 'focus', targetId: 'x' } }).mode).toBe('seekTarget');
});

test('regroups first when not yet regrouped', () => {
  expect(decide({ ...base, regrouped: false }).mode).toBe('regroup');
  expect(decide({ ...base, regrouped: false, teammatesAlive: 0 }).mode).toBe('patrol');
});

test('investigates recent noise, else patrols', () => {
  expect(decide({ ...base, noise: { pos: { x: 0, y: 0, z: 0 }, age: 3 } }).mode).toBe('investigate');
  expect(decide({ ...base, noise: { pos: { x: 0, y: 0, z: 0 }, age: 11 } }).mode).toBe('patrol');
});

test('chooseGear picks by distance', () => {
  const L: Loadout = { right: ['blade', 'straightShot', null, null], left: ['shield', null, null, null] };
  const ok = { right: true, left: true };
  expect(chooseGear(L, ok, 2)).toEqual({ hand: 'right', slot: 0 });
  expect(chooseGear(L, ok, 30)).toEqual({ hand: 'right', slot: 1 });
  expect(chooseGear(L, ok, 120)).toBe(null);
});

test('chooseGear skips lost arms and two-handed gear without both arms', () => {
  const L: Loadout = { right: ['sniperRifle', null, null, null], left: ['straightShot', null, null, null] };
  expect(chooseGear(L, { right: true, left: false }, 60)).toBe(null);
  expect(chooseGear(L, { right: false, left: true }, 60)).toEqual({ hand: 'left', slot: 0 });
});

test('low gauge without recent damage keeps fighting', () => {
  expect(decide({ ...base, gaugeRatio: 0.2, underFire: false, visibleEnemies: [{ id: 'a', dist: 20 }] })).toEqual({ mode: 'engage', targetId: 'a' });
  expect(decide({ ...base, gaugeRatio: 0.2, underFire: true, visibleEnemies: [{ id: 'a', dist: 20 }] }).mode).toBe('retreat');
});

test('chooseSplit: 8 below 15 m, 4 in between, 1 beyond 50 m, 1 against a shield', () => {
  expect(chooseSplit(10, false)).toBe(8);
  expect(chooseSplit(30, false)).toBe(4);
  expect(chooseSplit(60, false)).toBe(1);
  expect(chooseSplit(10, true)).toBe(1);
});

test('chooseGear: lance up close, dagger slash at 1.5 m and throw at 15 m, never the wire or cloak', () => {
  const ok = { right: true, left: true };
  const lancer: Loadout = { right: ['lance', 'straightShot', null, null], left: ['wire', 'cloak', null, null] };
  expect(chooseGear(lancer, ok, 3)).toEqual({ hand: 'right', slot: 0 });
  expect(chooseGear(lancer, ok, 1)).toEqual({ hand: 'right', slot: 0 });
  expect(chooseGear(lancer, ok, 20)).toEqual({ hand: 'right', slot: 1 });
  const dagger: Loadout = { right: ['straightShot', 'throwDagger', null, null], left: [null, null, null, null] };
  expect(chooseGear(dagger, ok, 1.5)).toEqual({ hand: 'right', slot: 1 });
  expect(chooseGear(dagger, ok, 15)).toEqual({ hand: 'right', slot: 1 });
  expect(chooseGear(dagger, ok, 40)).toEqual({ hand: 'right', slot: 0 });
  const support: Loadout = { right: ['wire', 'cloak', null, null], left: ['jumpPad', null, null, null] };
  for (const d of [1, 10, 30, 80]) expect(chooseGear(support, ok, d)).toBeNull();
});
