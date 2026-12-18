import { expect, test } from 'vitest';
import { DEFAULT_RULES } from '../../src/data/rules';
import { absorbWithShield, applyHit, armUsable, createBody, moveMultipliers, spendGauge, tickLeak, type Hit } from '../../src/core/body';

const R = DEFAULT_RULES;
const hit = (p: Partial<Hit>): Hit => ({ part: 'torso', vitalCore: false, damage: 10, lethal: false, attackerId: 'r1', attackerTeam: 'red', ...p });

test('torso hit reduces gauge only', () => {
  const b = createBody(100, R);
  applyHit(b, hit({ damage: 25 }), R);
  expect(b.gauge).toBe(75);
  expect(b.out).toBe(false);
});

test('limb is lost when durability is exceeded', () => {
  const b = createBody(100, R);
  const o = applyHit(b, hit({ part: 'armR', damage: 30 }), R);
  expect(o.lostLimb).toBe('armR');
  expect(armUsable(b, 'right')).toBe(false);
  expect(b.gauge).toBe(70);
});

test('lethal hit on head is instant out', () => {
  const b = createBody(140, R);
  applyHit(b, hit({ part: 'head', damage: 5, lethal: true }), R);
  expect(b.out).toBe(true);
  expect(b.outCause).toBe('vital');
});

test('lethal hit on chest core is instant out', () => {
  const b = createBody(140, R);
  applyHit(b, hit({ vitalCore: true, damage: 5, lethal: true }), R);
  expect(b.outCause).toBe('vital');
});

test('non-lethal hit on head deals double', () => {
  const b = createBody(100, R);
  applyHit(b, hit({ part: 'head', damage: 10 }), R);
  expect(b.gauge).toBe(80);
  expect(b.out).toBe(false);
});

test('gauge reaching zero is out by gauge', () => {
  const b = createBody(20, R);
  applyHit(b, hit({ damage: 25 }), R);
  expect(b.out).toBe(true);
  expect(b.outCause).toBe('gauge');
  expect(b.gauge).toBe(0);
});

test('hits on an out body change nothing', () => {
  const b = createBody(20, R);
  applyHit(b, hit({ damage: 25 }), R);
  const o = applyHit(b, hit({ damage: 5 }), R);
  expect(o.gaugeDamage).toBe(0);
  expect(o.becameOut).toBe(false);
});

test('leak drains 1 per lost limb per second', () => {
  const b = createBody(100, R);
  applyHit(b, hit({ part: 'legL', damage: 40 }), R);
  applyHit(b, hit({ part: 'armL', damage: 30 }), R);
  tickLeak(b, 1, R);
  expect(b.gauge).toBeCloseTo(100 - 70 - 2);
});

test('leak can cause out by gauge', () => {
  const b = createBody(41, R);
  applyHit(b, hit({ part: 'legL', damage: 40 }), R);
  expect(tickLeak(b, 1.5, R)).toBe(true);
  expect(b.outCause).toBe('gauge');
});

test('spending never kills: refused when gauge <= cost', () => {
  const b = createBody(100, R);
  b.gauge = 6;
  expect(spendGauge(b, 6)).toBe(false);
  expect(b.gauge).toBe(6);
  expect(spendGauge(b, 5)).toBe(true);
  expect(b.gauge).toBe(1);
});

test('shield absorbs until gauge would hit zero, the rest passes', () => {
  const b = createBody(100, R);
  b.gauge = 21;
  expect(absorbWithShield(b, 30, 1.0)).toBe(10);
  expect(b.gauge).toBe(1);
});

test('move multipliers by legs', () => {
  const b = createBody(100, R);
  expect(moveMultipliers(b, R)).toEqual({ speed: 1, jump: 1 });
  applyHit(b, hit({ part: 'legL', damage: 40 }), R);
  expect(moveMultipliers(b, R)).toEqual({ speed: 0.6, jump: 0.6 });
  applyHit(b, hit({ part: 'legR', damage: 40 }), R);
  expect(moveMultipliers(b, R).jump).toBe(0);
  expect(moveMultipliers(b, R).speed).toBeCloseTo(1.5 / 7);
});
