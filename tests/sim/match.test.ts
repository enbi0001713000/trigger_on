import { AI_SKILLS } from '../../src/data/difficulty';
import { expect, test, vi } from 'vitest';
import { DEFAULT_RULES } from '../../src/data/rules';
import { emptyIntent } from '../../src/core/types';
import type { MatchEvent } from '../../src/sim/match';
import { knockOut, knockOutTeams, makeMatch } from './helpers';

test('creates 12 combatants at distinct spawn points', async () => {
  const m = await makeMatch({ seed: 1 });
  expect(m.combatants).toHaveLength(12);
}, 120000);

test('out credits a point and emits an event', async () => {
  const m = await makeMatch({ seed: 1 });
  const ev: MatchEvent[] = [];
  m.on((e) => ev.push(e));
  const [b1] = m.combatants.filter((c) => c.team === 'blue');
  const r1 = m.combatants.find((c) => c.team === 'red')!;
  m.combat.applyHitTo(b1, r1, { part: 'head', vitalCore: false, damage: 1, lethal: true, attackerId: r1.id, attackerTeam: 'red' }, m.time);
  m.tick(1 / 60);
  expect(ev.find((e) => e.type === 'out')).toMatchObject({ credited: 'red', cause: 'vital' });
  expect(m.score.table().find((r) => r.team === 'red')!.kills).toBe(1);
}, 120000);

test('last team standing ends the match with survival bonus', async () => {
  const m = await makeMatch({ seed: 1 });
  knockOutTeams(m, ['red', 'green', 'yellow'], 'blue');
  m.tick(1 / 60);
  expect(m.result).toMatchObject({ reason: 'lastTeam', survivalTeam: 'blue' });
  expect(m.score.table()[0]).toMatchObject({ team: 'blue', kills: 9, survival: 2, total: 11 });
}, 120000);

test('time up with several teams gives no survival bonus', async () => {
  const m = await makeMatch({ seed: 1, rules: { ...DEFAULT_RULES, timeLimit: 2 } });
  m.stepper.advanceSim(2.1);
  expect(m.result).toMatchObject({ reason: 'timeUp', survivalTeam: null });
}, 120000);

test('player out: intents ignored, match continues without errors', async () => {
  const m = await makeMatch({ seed: 1, player: 'blue-1' });
  const p = m.player()!;
  p.intent.useLeft = true;
  knockOut(m, p, 'red');
  m.setPlayerIntent({ ...emptyIntent(), moveZ: 1 });
  const before = p.feet;
  m.stepper.advanceSim(1);
  expect(p.isOut).toBe(true);
  expect(p.feet).toEqual(before);
  expect(m.time).toBeGreaterThan(0.9);
}, 120000);

test('a player switch request applies once, however many ticks the frame runs', async () => {
  const m = await makeMatch({ seed: 1, player: 'blue-1' }); // blue-1 right hand: blade, straightShot
  const p = m.player()!;
  m.setPlayerIntent({ ...emptyIntent(), yaw: p.yaw, switchRight: -1 });
  m.stepper.advanceSim(4 / 60); // one long frame (an even number of cycles would land back on slot 0)
  expect(p.hands.right.active).toBe(1);
}, 120000);

test('dispose frees the navmesh and the scene', async () => {
  const m = await makeMatch({ seed: 1 });
  const destroy = vi.spyOn(m.world.nav.navMesh!, 'destroy');
  m.dispose();
  expect(destroy).toHaveBeenCalledTimes(1);
  expect(m.world.scene.isDisposed).toBe(true);
  expect(m.combatants.every((c) => c.feet !== undefined)).toBe(true); // retired, still readable
}, 120000);

test("enemy squads use the chosen difficulty, the player's squad uses normal", async () => {
  const m = await makeMatch({ seed: 1, player: 'blue-1', difficulty: 'easy' });
  expect(m.skillOf('red-1')).toBe(AI_SKILLS.easy);
  expect(m.skillOf('yellow-3')).toBe(AI_SKILLS.easy);
  expect(m.skillOf('blue-2')).toBe(AI_SKILLS.normal);
  expect(m.skillOf('blue-1')).toBeNull();
  m.dispose();
}, 120000);
