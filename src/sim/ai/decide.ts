import type { SplitCount } from '../../core/split';
import type { Loadout } from '../../core/loadout';
import type { Hand, Order, Vec3 } from '../../core/types';
import { GEARS, type GearId } from '../../data/gears';

/**
 * 'watch': held back by the cap on enemies engaging the player; faces the player without firing (set by Brain).
 * 'lob': arc shots at where a hidden enemy was last seen (set by Brain).
 */
export type Mode = 'engage' | 'retreat' | 'regroup' | 'holdPoint' | 'seekTarget' | 'investigate' | 'patrol' | 'watch' | 'lob';

export interface DecisionInput {
  gaugeRatio: number;
  visibleEnemies: { id: string; dist: number }[];
  order: Order;
  focusLastKnown: Vec3 | null;
  regrouped: boolean;
  teammatesAlive: number;
  noise: { pos: Vec3; age: number } | null;
  /** Hit recently. Low gauge only makes an AI retreat while under fire; undefined counts as under fire. */
  underFire?: boolean;
}

const MOVE_ORDER_ENGAGE_DIST = 30;
const RETREAT_GAUGE_RATIO = 0.25;
const NOISE_MEMORY_SEC = 10;

function nearest(list: { id: string; dist: number }[]): { id: string; dist: number } | null {
  let best: { id: string; dist: number } | null = null;
  for (const e of list) if (!best || e.dist < best.dist) best = e;
  return best;
}

/** First matching rule wins; see the M1 plan, Task 10. */
export function decide(i: DecisionInput): { mode: Mode; targetId: string | null } {
  const seen = i.visibleEnemies;
  if (i.order.kind === 'move') {
    const close = nearest(seen.filter((e) => e.dist <= MOVE_ORDER_ENGAGE_DIST));
    return close ? { mode: 'engage', targetId: close.id } : { mode: 'holdPoint', targetId: null };
  }
  if (i.order.kind === 'focus') {
    const id = i.order.targetId;
    return seen.some((e) => e.id === id) ? { mode: 'engage', targetId: id } : { mode: 'seekTarget', targetId: id };
  }
  const closest = nearest(seen);
  if (closest && i.gaugeRatio < RETREAT_GAUGE_RATIO && i.underFire !== false) return { mode: 'retreat', targetId: closest.id };
  if (closest) return { mode: 'engage', targetId: closest.id };
  if (i.order.kind === 'regroup' || (!i.regrouped && i.teammatesAlive > 0)) return { mode: 'regroup', targetId: null };
  if (i.noise && i.noise.age <= NOISE_MEMORY_SEC) return { mode: 'investigate', targetId: null };
  return { mode: 'patrol', targetId: null };
}

/** Distance bands, checked in order. */
/** First fit wins. Wire, cloak and arc shot are never picked by distance. */
const BANDS: { gear: GearId; fits: (d: number) => boolean }[] = [
  { gear: 'throwDagger', fits: (d) => d <= 1.8 },
  { gear: 'blade', fits: (d) => d <= 3.5 },
  { gear: 'lance', fits: (d) => d <= 4.5 },
  { gear: 'sniperRifle', fits: (d) => d >= 40 },
  { gear: 'fastSniper', fits: (d) => d >= 40 },
  { gear: 'heavySniper', fits: (d) => d >= 40 },
  { gear: 'throwDagger', fits: (d) => d >= 4 && d <= 25 },
  { gear: 'straightShot', fits: (d) => d <= 90 },
  { gear: 'homingShot', fits: (d) => d <= 80 },
  { gear: 'blastShot', fits: (d) => d <= 60 },
];

/**
 * The hand and slot holding a gear that suits `dist`, preferring the right hand; null if none. `prefer` is tried
 * first when it is held and the target is 10–50 m away.
 */
export function chooseGear(
  slots: Loadout,
  armOk: { right: boolean; left: boolean },
  dist: number,
  prefer: GearId | null = null,
): { hand: Hand; slot: number } | null {
  if (prefer && dist >= 10 && dist <= 50 && !(GEARS[prefer].twoHanded && !(armOk.right && armOk.left))) {
    for (const hand of ['right', 'left'] as const) {
      if (!armOk[hand]) continue;
      const slot = slots[hand].indexOf(prefer);
      if (slot >= 0) return { hand, slot };
    }
  }
  for (const band of BANDS) {
    if (!band.fits(dist)) continue;
    if (GEARS[band.gear].twoHanded && !(armOk.right && armOk.left)) continue;
    for (const hand of ['right', 'left'] as const) {
      if (!armOk[hand]) continue;
      const slot = slots[hand].indexOf(band.gear);
      if (slot >= 0) return { hand, slot };
    }
  }
  return null;
}

/** Pellets per volley for the AI: many up close, one far away or against a raised shield. */
export function chooseSplit(dist: number, targetShielding: boolean): SplitCount {
  if (targetShielding || dist > 50) return 1;
  if (dist < 15) return 8;
  return 4;
}
