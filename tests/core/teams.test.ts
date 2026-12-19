import { expect, test } from 'vitest';
import { validateLoadout, type Loadout } from '../../src/core/loadout';
import { DEFAULT_BLUE, M1_TEAMS, squadTeams } from '../../src/data/teams';
import type { GearId } from '../../src/data/gears';

const s = (...g: GearId[]) => [...g, null, null, null, null].slice(0, 4);

test('squadTeams puts the given loadouts on blue and keeps the enemies', () => {
  const blue: Loadout[] = [
    { right: s('lance'), left: s('cloak') },
    { right: s('arcShot'), left: s('wire') },
    { right: s('heavySniper'), left: s() },
  ];
  const teams = squadTeams(blue);
  expect(teams.map((t) => t.id)).toEqual(['blue', 'red', 'green', 'yellow']);
  expect(teams[0].members.map((m) => m.loadout)).toEqual(blue);
  expect(teams[0].members.map((m) => m.name)).toEqual(['青-1', '青-2', '青-3']);
  const enemy = (i: number) => teams[i].members.map((m) => [m.loadout.right, m.loadout.left]);
  expect(enemy(1)).toEqual([
    [s('lance', 'straightShot'), s('shield')],
    [s('blade', 'blastShot'), s('shield', 'cloak')],
    [s('straightShot', 'homingShot'), s('shield')],
  ]);
  expect(enemy(2)).toEqual([
    [s('heavySniper', 'straightShot'), s('shield', 'jumpPad')],
    [s('fastSniper', 'arcShot'), s('shield', 'jumpPad')],
    [s('blade', 'straightShot'), s('shield', 'jumpPad')],
  ]);
  expect(enemy(3)).toEqual([
    [s('throwDagger', 'straightShot'), s('shield', 'cloak')],
    [s('arcShot', 'homingShot'), s('shield')],
    [s('sniperRifle', 'blastShot'), s('shield')],
  ]);
  expect(teams[1].members.map((m) => m.maxGauge)).toEqual([130, 120, 100]);
});

test('the default squad is the M1 blue squad', () => {
  expect(M1_TEAMS[0].members.map((m) => m.loadout)).toEqual(DEFAULT_BLUE);
  expect(DEFAULT_BLUE[0]).toEqual({ right: s('blade', 'straightShot'), left: s('shield', 'jumpPad') });
});

test('every enemy loadout is valid and every squad has a close-range gear', () => {
  for (const t of squadTeams(DEFAULT_BLUE)) {
    for (const m of t.members) expect(validateLoadout(m.loadout)).toBe(null);
    const close = t.members.some((m) => m.loadout.right.some((g) => g === 'blade' || g === 'lance' || g === 'throwDagger'));
    expect(close).toBe(true);
  }
});

test('squadTeams copies the loadouts, so editing the input later changes nothing', () => {
  const blue = DEFAULT_BLUE.map((l) => ({ right: [...l.right], left: [...l.left] }));
  const teams = squadTeams(blue);
  blue[0].right[0] = 'lance';
  expect(teams[0].members[0].loadout.right[0]).toBe('blade');
});
