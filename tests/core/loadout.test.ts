import { expect, test } from 'vitest';
import { DEFAULT_RULES } from '../../src/data/rules';
import { GEARS } from '../../src/data/gears';
import { createBody } from '../../src/core/body';
import { createHands, cycleSwitch, requestSwitch, twoHandedActive, usableGear, validateLoadout, type Loadout } from '../../src/core/loadout';

const R = DEFAULT_RULES;
const L: Loadout = { right: ['blade', 'straightShot', null, null], left: ['shield', 'jumpPad', null, null] };

test('starts with first non-empty slot active', () => {
  const h = createHands(L);
  expect(usableGear(h, 'right', createBody(100, R), 0)).toBe('blade');
});

test('switching takes 0.3s', () => {
  const h = createHands(L);
  const b = createBody(100, R);
  requestSwitch(h, 'right', 1, 10, R);
  expect(usableGear(h, 'right', b, 10.2)).toBe(null);
  expect(usableGear(h, 'right', b, 10.31)).toBe('straightShot');
});

test('switching to an empty slot is ignored', () => {
  const h = createHands(L);
  requestSwitch(h, 'right', 3, 0, R);
  expect(usableGear(h, 'right', createBody(100, R), 1)).toBe('blade');
});

test('cycle skips empty slots and wraps', () => {
  const h = createHands(L);
  cycleSwitch(h, 'right', 0, R);
  cycleSwitch(h, 'right', 1, R);
  expect(usableGear(h, 'right', createBody(100, R), 2)).toBe('blade');
});

test('lost arm disables that hand', () => {
  const h = createHands(L);
  const b = createBody(100, R);
  b.limbs.armL.lost = true;
  expect(usableGear(h, 'left', b, 0)).toBe(null);
  expect(usableGear(h, 'right', b, 0)).toBe('blade');
});

test('two-handed sniper blocks the other hand', () => {
  const h = createHands({ right: ['sniperRifle', null, null, null], left: ['shield', null, null, null] });
  const b = createBody(100, R);
  expect(twoHandedActive(h, b, 0)).toBe('right');
  expect(usableGear(h, 'left', b, 0)).toBe(null);
});

test('two-handed gear is unusable with either arm lost', () => {
  const h = createHands({ right: ['sniperRifle', null, null, null], left: [null, null, null, null] });
  const b = createBody(100, R);
  b.limbs.armL.lost = true;
  expect(usableGear(h, 'right', b, 0)).toBe(null);
});

test('every gear in the table has sane values', () => {
  for (const g of Object.values(GEARS)) {
    expect(g.cost).toBeGreaterThanOrEqual(0);
    expect(g.cooldown).toBeGreaterThanOrEqual(0);
    expect(g.name.length).toBeGreaterThan(0);
    if (g.kind === 'shooter' || g.kind === 'sniper') {
      expect(g.damage).toBeGreaterThan(0);
      expect(g.projectileSpeed).toBeGreaterThan(0);
      expect(g.range).toBeGreaterThan(0);
    }
    if (g.kind === 'melee') {
      expect(g.damage).toBeGreaterThan(0);
      expect(g.range).toBeGreaterThan(0);
      expect(g.arcDeg).toBeGreaterThan(0);
    }
  }
  expect(GEARS.sniperRifle.twoHanded).toBe(true);
});

test('validateLoadout accepts a normal loadout and the same gear in both hands', () => {
  expect(validateLoadout(L)).toBe(null);
  expect(validateLoadout({ right: ['shield', null, null, null], left: ['shield', null, null, null] })).toBe(null);
});

test('validateLoadout refuses an empty loadout', () => {
  expect(validateLoadout({ right: [null, null, null, null], left: [null, null, null, null] })).toBe('ギアを1つ以上入れてください');
});

test('validateLoadout refuses the same gear twice in one hand', () => {
  expect(validateLoadout({ right: ['blade', null, 'blade', null], left: [null, null, null, null] })).toBe('同じ手に同じギアは1つまでです');
});

test('validateLoadout refuses an unknown id or a hand without 4 slots', () => {
  const unknown = { right: ['laser', null, null, null], left: [null, null, null, null] } as unknown as Loadout;
  expect(validateLoadout(unknown)).toBe('不明なギアがあります');
  expect(validateLoadout({ right: ['blade', null, null], left: [null, null, null, null] })).toBe('不明なギアがあります');
  expect(validateLoadout({ right: ['blade', null, null, null] } as unknown as Loadout)).toBe('不明なギアがあります');
});
