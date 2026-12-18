import type { TeamId } from '../core/types';
import type { GearId } from './gears';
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

/** The four M1 squads. Blue is the player's. */
export const M1_TEAMS: TeamDef[] = [
  team('blue', [
    { gauge: 120, right: ['blade', 'straightShot'], left: ['shield', 'jumpPad'] },
    { gauge: 110, right: ['straightShot', 'homingShot'], left: ['shield'] },
    { gauge: 100, right: ['sniperRifle', 'straightShot'], left: ['shield', 'jumpPad'] },
  ]),
  team('red', [
    { gauge: 130, right: ['blade', 'straightShot'], left: ['shield'] },
    { gauge: 120, right: ['blade', 'straightShot'], left: ['shield'] },
    { gauge: 100, right: ['straightShot', 'homingShot'], left: ['shield'] },
  ]),
  team('green', [
    { gauge: 100, right: ['sniperRifle', 'straightShot'], left: ['shield', 'jumpPad'] },
    { gauge: 100, right: ['sniperRifle', 'straightShot'], left: ['shield', 'jumpPad'] },
    { gauge: 110, right: ['blade', 'straightShot'], left: ['shield', 'jumpPad'] },
  ]),
  team('yellow', [
    { gauge: 110, right: ['blade', 'straightShot'], left: ['shield'] },
    { gauge: 120, right: ['straightShot', 'homingShot'], left: ['shield'] },
    { gauge: 110, right: ['sniperRifle', 'straightShot'], left: ['shield'] },
  ]),
];
