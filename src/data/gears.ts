export type GearId =
  | 'blade' | 'lance' | 'throwDagger'
  | 'straightShot' | 'homingShot' | 'arcShot' | 'blastShot'
  | 'sniperRifle' | 'fastSniper' | 'heavySniper'
  | 'shield' | 'jumpPad' | 'wire' | 'cloak';
export type GearKind = 'melee' | 'shooter' | 'sniper' | 'support';

export interface GearDef {
  id: GearId;
  kind: GearKind;
  name: string;
  lethal: boolean;
  twoHanded: boolean;
  cost: number;
  cooldown: number;
  /** Melee: per swing. Shooter: the whole volley, split across its pellets. Sniper: per round. */
  damage: number;
  range: number;
  /** m/s; 0 means not a projectile. */
  projectileSpeed: number;
  /** m/s² pulling projectiles down; 0 flies straight. */
  gravity: number;
  spreadDeg: number;
  homingTurnDegPerSec: number;
  lockConeDeg: number;
  /** Melee: the full width of the swing. */
  arcDeg: number;
  scopeFovRad: number;
  absorbRatio: number;
  launchSpeed: number;
  lifetime: number;
  /** Blast shot: the radius of one unsplit blast. */
  blastRadius: number;
  /** Heavy rifle: rounds pass through shields. */
  pierceShield: boolean;
  /** Heavy rifle: seconds for a full charge. */
  chargeSec: number;
  /** Lance: after a thrust, run at slowFactor for slowSec. */
  slowSec: number;
  slowFactor: number;
  /** Throwing dagger. */
  throwDamage: number;
  throwSpeed: number;
  throwRange: number;
  throwCost: number;
  stock: number;
  returnSec: number;
  /** Hold at least this long, then release, to throw. */
  holdSec: number;
  /** Cloak. */
  drainPerSec: number;
  minGauge: number;
  revealRange: number;
  /** Wire. */
  maxLen: number;
  maxCount: number;
  pendingSec: number;
  slideSpeed: number;
  grabRange: number;
}

const BASE: Omit<GearDef, 'id' | 'kind' | 'name'> = {
  lethal: false,
  twoHanded: false,
  cost: 0,
  cooldown: 0,
  damage: 0,
  range: 0,
  projectileSpeed: 0,
  gravity: 0,
  spreadDeg: 0,
  homingTurnDegPerSec: 0,
  lockConeDeg: 0,
  arcDeg: 0,
  scopeFovRad: 0,
  absorbRatio: 0,
  launchSpeed: 0,
  lifetime: 0,
  blastRadius: 0,
  pierceShield: false,
  chargeSec: 0,
  slowSec: 0,
  slowFactor: 1,
  throwDamage: 0,
  throwSpeed: 0,
  throwRange: 0,
  throwCost: 0,
  stock: 0,
  returnSec: 0,
  holdSec: 0,
  drainPerSec: 0,
  minGauge: 0,
  revealRange: 0,
  maxLen: 0,
  maxCount: 0,
  pendingSec: 0,
  slideSpeed: 0,
  grabRange: 0,
};

export const GEARS: Record<GearId, GearDef> = {
  blade: { ...BASE, id: 'blade', kind: 'melee', name: 'ブレード', lethal: true, cooldown: 0.45, damage: 45, range: 2.2, arcDeg: 100 },
  lance: {
    ...BASE, id: 'lance', kind: 'melee', name: 'ランス', lethal: true,
    cooldown: 0.9, damage: 50, range: 4, arcDeg: 20, slowSec: 0.6, slowFactor: 0.4,
  },
  throwDagger: {
    ...BASE, id: 'throwDagger', kind: 'melee', name: 'スローダガー',
    cooldown: 0.35, damage: 30, range: 1.8, arcDeg: 90,
    throwDamage: 25, throwSpeed: 60, throwRange: 40, throwCost: 3, stock: 2, returnSec: 3, holdSec: 0.3, gravity: 3,
  },
  straightShot: {
    ...BASE, id: 'straightShot', kind: 'shooter', name: '直進弾',
    cost: 6, cooldown: 0.6, damage: 32, range: 90, projectileSpeed: 120, spreadDeg: 1.0,
  },
  homingShot: {
    ...BASE, id: 'homingShot', kind: 'shooter', name: '追尾弾',
    cost: 6, cooldown: 0.9, damage: 24, range: 80, projectileSpeed: 45, homingTurnDegPerSec: 90, lockConeDeg: 15,
  },
  arcShot: {
    ...BASE, id: 'arcShot', kind: 'shooter', name: '曲射弾',
    cost: 6, cooldown: 0.9, damage: 28, range: 70, projectileSpeed: 35, gravity: 20, spreadDeg: 0.3,
  },
  blastShot: {
    ...BASE, id: 'blastShot', kind: 'shooter', name: '炸裂弾',
    cost: 8, cooldown: 1.1, damage: 30, range: 70, projectileSpeed: 50, spreadDeg: 1.5, blastRadius: 4,
  },
  sniperRifle: {
    ...BASE, id: 'sniperRifle', kind: 'sniper', name: '標準狙撃銃', lethal: true, twoHanded: true,
    cost: 8, cooldown: 1.5, damage: 60, range: 400, projectileSpeed: 400, scopeFovRad: 0.35,
  },
  fastSniper: {
    ...BASE, id: 'fastSniper', kind: 'sniper', name: '高速狙撃銃', twoHanded: true,
    cost: 6, cooldown: 0.8, damage: 35, range: 400, projectileSpeed: 1000, scopeFovRad: 0.35,
  },
  heavySniper: {
    ...BASE, id: 'heavySniper', kind: 'sniper', name: '重狙撃銃', lethal: true, twoHanded: true,
    cost: 14, cooldown: 1.8, damage: 90, range: 400, projectileSpeed: 300, scopeFovRad: 0.3, chargeSec: 1, pierceShield: true,
  },
  shield: { ...BASE, id: 'shield', kind: 'support', name: 'シールド', range: 0.9, absorbRatio: 1.0 },
  jumpPad: { ...BASE, id: 'jumpPad', kind: 'support', name: 'ジャンプ台', cost: 5, cooldown: 2.0, launchSpeed: 22, lifetime: 10 },
  wire: {
    ...BASE, id: 'wire', kind: 'support', name: 'ワイヤー',
    cost: 4, range: 40, maxLen: 40, maxCount: 3, pendingSec: 5, slideSpeed: 18, grabRange: 1.5,
  },
  cloak: { ...BASE, id: 'cloak', kind: 'support', name: '透明化', drainPerSec: 4, minGauge: 10, revealRange: 12 },
};

/** Every gear the loadout screen offers, in its display order. */
export const EDITABLE_GEARS: readonly GearId[] = [
  'blade', 'lance', 'throwDagger',
  'straightShot', 'homingShot', 'arcShot', 'blastShot',
  'sniperRifle', 'fastSniper', 'heavySniper',
  'shield', 'jumpPad', 'wire', 'cloak',
];

export function isGearId(x: unknown): x is GearId {
  return typeof x === 'string' && Object.prototype.hasOwnProperty.call(GEARS, x);
}
