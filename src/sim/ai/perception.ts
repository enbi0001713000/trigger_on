import type { Combatant } from '../combatant';
import type { World } from '../world';

export const AI_SKILL_NORMAL = {
  aimErrorDeg: 4,
  reactionSec: 0.35,
  thinkHz: 10,
  viewDistance: 150,
  fovDeg: 120,
  hearRange: 80,
  memorySec: 10,
};
export type AiSkill = typeof AI_SKILL_NORMAL;

/** In range, inside the horizontal field of view of a's facing, and nothing static between a's eye and b's chest. */
export function canSee(world: World, a: Combatant, b: Combatant, skill: AiSkill): boolean {
  if (b.isOut) return false;
  const eye = a.eye;
  const chest = b.chest;
  const dx = chest.x - eye.x;
  const dy = chest.y - eye.y;
  const dz = chest.z - eye.z;
  if (Math.hypot(dx, dy, dz) > skill.viewDistance) return false;
  const flat = Math.hypot(dx, dz);
  if (flat > 1e-6) {
    const cos = (Math.sin(a.yaw) * dx + Math.cos(a.yaw) * dz) / flat;
    if (cos < Math.cos(((skill.fovDeg / 2) * Math.PI) / 180)) return false;
  }
  return !world.raycast(eye, chest).hit;
}
