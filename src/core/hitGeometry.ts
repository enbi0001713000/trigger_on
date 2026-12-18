import { forward, right, type PartId, type Vec3 } from './types';

export const BODY_HEIGHT = 1.75;

export interface Capsule {
  a: Vec3;
  b: Vec3;
  r: number;
}

/** Fixed standing pose in local space (+x right, +y up, +z forward). */
const POSE: { part: PartId; a: [number, number, number]; b: [number, number, number]; r: number }[] = [
  { part: 'head', a: [0, 1.62, 0], b: [0, 1.62, 0], r: 0.13 },
  { part: 'torso', a: [0, 1.05, 0], b: [0, 1.42, 0], r: 0.22 },
  { part: 'armR', a: [0.3, 1.45, 0], b: [0.3, 0.85, 0], r: 0.07 },
  { part: 'armL', a: [-0.3, 1.45, 0], b: [-0.3, 0.85, 0], r: 0.07 },
  { part: 'legR', a: [0.12, 0.9, 0], b: [0.12, 0.05, 0], r: 0.09 },
  { part: 'legL', a: [-0.12, 0.9, 0], b: [-0.12, 0.05, 0], r: 0.09 },
];

/** Centre of the chest: a vital spot inside the torso. */
export const VITAL_CORE = { y: 1.3, r: 0.12 };

const sub = (p: Vec3, q: Vec3): Vec3 => ({ x: p.x - q.x, y: p.y - q.y, z: p.z - q.z });
const dot = (p: Vec3, q: Vec3): number => p.x * q.x + p.y * q.y + p.z * q.z;

function toWorld(feet: Vec3, yaw: number, l: [number, number, number]): Vec3 {
  const r = right(yaw);
  const f = forward(yaw);
  return {
    x: feet.x + r.x * l[0] + f.x * l[2],
    y: feet.y + l[1],
    z: feet.z + r.z * l[0] + f.z * l[2],
  };
}

export function partCapsules(feet: Vec3, yaw: number): { part: PartId; capsule: Capsule }[] {
  return POSE.map((p) => ({ part: p.part, capsule: { a: toWorld(feet, yaw, p.a), b: toWorld(feet, yaw, p.b), r: p.r } }));
}

const inUnit = (t: number): boolean => t >= 0 && t <= 1;

/** First t∈[0,1] where the segment touches the sphere; 0 when it starts inside. */
export function segmentSphere(p0: Vec3, p1: Vec3, center: Vec3, r: number): number | null {
  const d = sub(p1, p0);
  const f = sub(p0, center);
  const c = dot(f, f) - r * r;
  if (c <= 0) return 0;
  const a = dot(d, d);
  if (a === 0) return null;
  const b = dot(f, d);
  const h = b * b - a * c;
  if (h < 0) return null;
  const t = (-b - Math.sqrt(h)) / a;
  return inUnit(t) ? t : null;
}

function pointSegmentDist2(p: Vec3, a: Vec3, b: Vec3): number {
  const ab = sub(b, a);
  const len2 = dot(ab, ab);
  const ap = sub(p, a);
  const s = len2 === 0 ? 0 : Math.max(0, Math.min(1, dot(ap, ab) / len2));
  const q = { x: a.x + ab.x * s - p.x, y: a.y + ab.y * s - p.y, z: a.z + ab.z * s - p.z };
  return dot(q, q);
}

/**
 * First t∈[0,1] where the segment touches the capsule; 0 when it starts inside.
 * The capsule is the union of a cylinder and two end spheres, so its first hit is the earliest of theirs.
 */
export function segmentCapsule(p0: Vec3, p1: Vec3, c: Capsule): number | null {
  if (pointSegmentDist2(p0, c.a, c.b) <= c.r * c.r) return 0;
  let best: number | null = null;
  const take = (t: number | null) => {
    if (t !== null && (best === null || t < best)) best = t;
  };
  take(segmentSphere(p0, p1, c.a, c.r));
  take(segmentSphere(p0, p1, c.b, c.r));
  const ba = sub(c.b, c.a);
  const baba = dot(ba, ba);
  if (baba > 1e-12) {
    const d = sub(p1, p0);
    const oa = sub(p0, c.a);
    const bad = dot(ba, d);
    const baoa = dot(ba, oa);
    const A = baba * dot(d, d) - bad * bad;
    if (A > 1e-12) {
      const B = baba * dot(oa, d) - baoa * bad;
      const C = baba * dot(oa, oa) - baoa * baoa - c.r * c.r * baba;
      const h = B * B - A * C;
      if (h >= 0) {
        const t = (-B - Math.sqrt(h)) / A;
        const y = baoa + t * bad;
        if (inUnit(t) && y > 0 && y < baba) take(t);
      }
    }
  }
  return best;
}

/** The nearest body part the segment hits. A torso hit is vital if the segment also touches the chest core. */
export function raycastBody(p0: Vec3, p1: Vec3, feet: Vec3, yaw: number): { part: PartId; t: number; vitalCore: boolean } | null {
  let hit: { part: PartId; t: number } | null = null;
  for (const { part, capsule } of partCapsules(feet, yaw)) {
    const t = segmentCapsule(p0, p1, capsule);
    if (t !== null && (hit === null || t < hit.t)) hit = { part, t };
  }
  if (!hit) return null;
  const core = { x: feet.x, y: feet.y + VITAL_CORE.y, z: feet.z };
  const vitalCore = hit.part === 'torso' && segmentSphere(p0, p1, core, VITAL_CORE.r) !== null;
  return { part: hit.part, t: hit.t, vitalCore };
}

/** Where the segment crosses a two-sided disc, or null. */
export function segmentDisc(p0: Vec3, p1: Vec3, center: Vec3, normal: Vec3, r: number): number | null {
  const d = sub(p1, p0);
  const denom = dot(d, normal);
  if (Math.abs(denom) < 1e-12) return null;
  const t = dot(sub(center, p0), normal) / denom;
  if (!inUnit(t)) return null;
  const p = { x: p0.x + d.x * t, y: p0.y + d.y * t, z: p0.z + d.z * t };
  const off = sub(p, center);
  return dot(off, off) <= r * r ? t : null;
}
