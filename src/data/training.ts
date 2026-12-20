import type { Vec3 } from '../core/types';
import type { Loadout } from '../core/loadout';
import type { TeamDef } from './teams';

/** A training dummy: it never attacks. Movers walk sideways across `span` metres centred on `feet`. */
export interface DummyDef {
  kind: 'still' | 'shield' | 'mover';
  feet: Vec3;
  yaw: number;
  span?: number;
  /** Fraction of run speed (7 m/s). */
  speed?: number;
}

/** The player starts on the west side of the main floor, facing the range lane (+x). */
export const TRAINING_PLAYER: { feet: Vec3; yaw: number } = { feet: { x: -30, y: 0, z: 0 }, yaw: Math.PI / 2 };

const facePlayer = (x: number, z: number): number => Math.atan2(TRAINING_PLAYER.feet.x - x, TRAINING_PLAYER.feet.z - z);
const at = (kind: DummyDef['kind'], x: number, y: number, z: number, extra: Partial<DummyDef> = {}): DummyDef => ({
  kind,
  feet: { x, y, z },
  yaw: facePlayer(x, z),
  ...extra,
});

/** Range dummies 10/30/60/120 m out, a shield dummy, a dummy on an 8 m tower, a slow and a fast mover, and one behind a low wall. */
export const TRAINING_DUMMIES: DummyDef[] = [
  at('still', -20, 0, -3),
  at('still', 0, 0, 3),
  at('still', 30, 0, -3),
  at('still', 90, 0, 3),
  at('shield', -15, 0, -15),
  at('still', 10, 8, -25),
  // Movers face west (-x), so they walk along z, across the player's view.
  at('mover', -5, 0, 18, { span: 12, speed: 0.43, yaw: -Math.PI / 2 }),
  at('mover', 5, 0, 18, { span: 12, speed: 1, yaw: -Math.PI / 2 }),
  at('still', 22, 0, -10),
];

const EMPTY = [null, null, null, null];

/** Blue-1 alone against the dummies (red). */
export function trainingTeams(player: Loadout): TeamDef[] {
  return [
    {
      id: 'blue',
      name: '青部隊',
      members: [{ id: 'blue-1', name: '青-1', team: 'blue', maxGauge: 120, loadout: { right: [...player.right], left: [...player.left] } }],
    },
    {
      id: 'red',
      name: '標的',
      members: TRAINING_DUMMIES.map((d, i) => ({
        id: `red-${i + 1}`,
        name: `標的${i + 1}`,
        team: 'red' as const,
        maxGauge: 100,
        loadout: { right: [...EMPTY], left: d.kind === 'shield' ? ['shield', null, null, null] : [...EMPTY] },
      })),
    },
  ];
}
