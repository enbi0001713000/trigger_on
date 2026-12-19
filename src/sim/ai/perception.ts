import { GEARS } from '../../data/gears';
import type { Combatant } from '../combatant';
import type { World } from '../world';

export interface AiSkill {
  /** Largest aim error, degrees. */
  aimErrorDeg: number;
  /** Tracking one target narrows the aim error down to this fraction of it, no further. */
  aimSettleFloor: number;
  /** Seconds from spotting a target to the first shot; the aim also lags the target by this much. */
  reactionSec: number;
  /** Seconds an enemy must stay in sight before it counts as spotted. */
  spotSec: number;
  thinkHz: number;
  viewDistance: number;
  fovDeg: number;
  hearRange: number;
  memorySec: number;
  /** Enemy AIs that may engage the player at once (Infinity: no cap). */
  maxOnPlayer: number;
}

/** In range, inside the horizontal field of view of a's facing, and nothing static between a's eye and b's chest. */
export function canSee(world: World, a: Combatant, b: Combatant, skill: AiSkill): boolean {
  if (b.isOut) return false;
  const eye = a.eye;
  const chest = b.chest;
  const dx = chest.x - eye.x;
  const dy = chest.y - eye.y;
  const dz = chest.z - eye.z;
  const range = b.cloaked ? Math.min(skill.viewDistance, GEARS.cloak.revealRange) : skill.viewDistance;
  if (Math.hypot(dx, dy, dz) > range) return false;
  const flat = Math.hypot(dx, dz);
  if (flat > 1e-6) {
    const cos = (Math.sin(a.yaw) * dx + Math.cos(a.yaw) * dz) / flat;
    if (cos < Math.cos(((skill.fovDeg / 2) * Math.PI) / 180)) return false;
  }
  return !world.raycast(eye, chest).hit;
}
