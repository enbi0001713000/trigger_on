import type { TeamId } from '../core/types';
import type { GearId } from './gears';
import type { Loadout } from '../core/loadout';
import type { MemberDef } from '../sim/combatant';

export interface TeamDef {
  id: TeamId;
  name: string;
  members: MemberDef[];
}

export const TEAM_LABEL: Record<TeamId, string> = { blue: '青', red: '赤', green: '緑', yellow: '黄' };

const slots = (...g: GearId[]): (GearId | null)[] => [...g, null, null, null, null].slice(0, 4);

function team(id: TeamId, members: { gauge: number; right: GearId[]; left: GearId[] }[]): TeamDef {
  return {
    id,
    name: `${TEAM_LABEL[id]}部隊`,
    members: members.map((m, i) => ({
      id: `${id}-${i + 1}`,
      name: `${TEAM_LABEL[id]}-${i + 1}`,
      team: id,
      maxGauge: m.gauge,
      loadout: { right: slots(...m.right), left: slots(...m.left) },
    })),
  };
}

const BLUE_GAUGES = [120, 110, 100];

/** Blue's loadouts before the player edits them (the M1 squad). */
export const DEFAULT_BLUE: Loadout[] = [
  { right: slots('blade', 'straightShot'), left: slots('shield', 'jumpPad') },
  { right: slots('straightShot', 'homingShot'), left: slots('shield') },
  { right: slots('sniperRifle', 'straightShot'), left: slots('shield', 'jumpPad') },
];

const copy = (l: Loadout): Loadout => ({ right: [...l.right], left: [...l.left] });

function blueTeam(blue: Loadout[]): TeamDef {
  const t = team('blue', BLUE_GAUGES.map((gauge) => ({ gauge, right: [], left: [] })));
  t.members.forEach((m, i) => (m.loadout = copy(blue[i] ?? DEFAULT_BLUE[i])));
  return t;
}

/** The three enemy squads, with the new gears mixed in (M2 part 1 design §7). */
const ENEMIES: TeamDef[] = [
  team('red', [
    { gauge: 130, right: ['lance', 'straightShot'], left: ['shield'] },
    { gauge: 120, right: ['blade', 'blastShot'], left: ['shield', 'cloak'] },
    { gauge: 100, right: ['straightShot', 'homingShot'], left: ['shield'] },
  ]),
  team('green', [
    { gauge: 100, right: ['heavySniper', 'straightShot'], left: ['shield', 'jumpPad'] },
    { gauge: 100, right: ['fastSniper', 'arcShot'], left: ['shield', 'jumpPad'] },
    { gauge: 110, right: ['blade', 'straightShot'], left: ['shield', 'jumpPad'] },
  ]),
  team('yellow', [
    { gauge: 110, right: ['throwDagger', 'straightShot'], left: ['shield', 'cloak'] },
    { gauge: 120, right: ['arcShot', 'homingShot'], left: ['shield'] },
    { gauge: 110, right: ['sniperRifle', 'blastShot'], left: ['shield'] },
  ]),
];

/** The four squads with blue carrying the given loadouts. Blue is the player's. */
export function squadTeams(blue: Loadout[]): TeamDef[] {
  const enemies = ENEMIES.map((t) => ({ ...t, members: t.members.map((m) => ({ ...m, loadout: copy(m.loadout) })) }));
  return [blueTeam(blue), ...enemies];
}

/** The four squads with blue's default loadouts. */
export const M1_TEAMS: TeamDef[] = squadTeams(DEFAULT_BLUE);
