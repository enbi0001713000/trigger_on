export type GearId = 'blade' | 'straightShot' | 'homingShot' | 'sniperRifle' | 'shield' | 'jumpPad';
export type GearKind = 'melee' | 'shooter' | 'sniper' | 'support';

export interface GearDef {
  id: GearId;
  kind: GearKind;
  name: string;
  lethal: boolean;
  twoHanded: boolean;
  cost: number;
  cooldown: number;
  damage: number;
  range: number;
  /** m/s; 0 means instant (hitscan) or not a projectile. */
  projectileSpeed: number;
  pellets: number;
  spreadDeg: number;
  homingTurnDegPerSec: number;
  lockConeDeg: number;
  arcDeg: number;
  scopeFovRad: number;
  absorbRatio: number;
  launchSpeed: number;
  lifetime: number;
}

const BASE: Omit<GearDef, 'id' | 'kind' | 'name'> = {
  lethal: false,
  twoHanded: false,
  cost: 0,
  cooldown: 0,
  damage: 0,
  range: 0,
  projectileSpeed: 0,
  pellets: 0,
  spreadDeg: 0,
  homingTurnDegPerSec: 0,
  lockConeDeg: 0,
  arcDeg: 0,
  scopeFovRad: 0,
  absorbRatio: 0,
  launchSpeed: 0,
  lifetime: 0,
};

export const GEARS: Record<GearId, GearDef> = {
  blade: { ...BASE, id: 'blade', kind: 'melee', name: 'ブレード', lethal: true, cooldown: 0.45, damage: 45, range: 2.2, arcDeg: 100 },
  straightShot: {
    ...BASE, id: 'straightShot', kind: 'shooter', name: '直進弾',
    cost: 6, cooldown: 0.6, damage: 8, range: 90, projectileSpeed: 120, pellets: 4, spreadDeg: 1.0,
  },
  homingShot: {
    ...BASE, id: 'homingShot', kind: 'shooter', name: '追尾弾',
    cost: 6, cooldown: 0.9, damage: 6, range: 80, projectileSpeed: 45, pellets: 4, homingTurnDegPerSec: 90, lockConeDeg: 15,
  },
  sniperRifle: {
    ...BASE, id: 'sniperRifle', kind: 'sniper', name: '標準狙撃銃', lethal: true, twoHanded: true,
    cost: 8, cooldown: 1.5, damage: 60, range: 400, scopeFovRad: 0.35,
  },
  shield: { ...BASE, id: 'shield', kind: 'support', name: 'シールド', range: 0.9, absorbRatio: 1.0 },
  jumpPad: { ...BASE, id: 'jumpPad', kind: 'support', name: 'ジャンプ台', cost: 5, cooldown: 2.0, launchSpeed: 22, lifetime: 10 },
};
