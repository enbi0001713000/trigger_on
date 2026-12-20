import { expect, test } from 'vitest';
import { EDITABLE_GEARS, GEARS } from '../../src/data/gears';

test('fourteen gears with the design values', () => {
  expect(EDITABLE_GEARS).toHaveLength(14);
  expect(new Set(EDITABLE_GEARS).size).toBe(14);
  expect(GEARS.lance).toMatchObject({ kind: 'melee', range: 4, arcDeg: 20, damage: 50, cooldown: 0.9, lethal: true, slowSec: 0.6, slowFactor: 0.4 });
  expect(GEARS.throwDagger).toMatchObject({
    kind: 'melee', range: 1.8, damage: 30, cooldown: 0.35, lethal: false,
    throwDamage: 25, throwSpeed: 60, throwRange: 40, throwCost: 3, stock: 2, returnSec: 3, holdSec: 0.3,
  });
  expect(GEARS.throwDagger.gravity).toBeGreaterThan(0);
  expect(GEARS.arcShot).toMatchObject({ kind: 'shooter', damage: 28, projectileSpeed: 35, range: 70, cost: 6, cooldown: 0.9 });
  expect(GEARS.arcShot.gravity).toBeGreaterThan(0);
  expect(GEARS.blastShot).toMatchObject({ kind: 'shooter', damage: 30, projectileSpeed: 50, range: 70, blastRadius: 4, cost: 8, cooldown: 1.1 });
  expect(GEARS.sniperRifle).toMatchObject({ projectileSpeed: 400, damage: 60, lethal: true, cooldown: 1.5, cost: 8 });
  expect(GEARS.fastSniper).toMatchObject({ kind: 'sniper', twoHanded: true, projectileSpeed: 1000, damage: 35, lethal: false, cooldown: 0.8, cost: 6 });
  expect(GEARS.heavySniper).toMatchObject({
    kind: 'sniper', twoHanded: true, projectileSpeed: 300, damage: 90, lethal: true, cooldown: 1.8, cost: 14, chargeSec: 1, pierceShield: true,
  });
  for (const id of ['sniperRifle', 'fastSniper', 'heavySniper'] as const) expect(GEARS[id].scopeFovRad).toBeGreaterThan(0);
  expect(GEARS.wire).toMatchObject({ kind: 'support', cost: 4, range: 40, maxLen: 40, maxCount: 3, pendingSec: 5, slideSpeed: 18, grabRange: 1.5 });
  expect(GEARS.cloak).toMatchObject({ kind: 'support', drainPerSec: 4, minGauge: 10, revealRange: 12 });
  expect(GEARS.straightShot.damage).toBe(32);
  expect(GEARS.homingShot.damage).toBe(24);
});

test('every editable gear is in the table under its own id', () => {
  for (const id of EDITABLE_GEARS) expect(GEARS[id].id).toBe(id);
  expect(Object.keys(GEARS).sort()).toEqual([...EDITABLE_GEARS].sort());
});
