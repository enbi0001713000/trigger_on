import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { PhysicsAggregate } from '@babylonjs/core/Physics/v2/physicsAggregate.js';
import { PhysicsShapeType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin.js';
import { spendGauge } from '../core/body';
import { usableGear } from '../core/loadout';
import { forward, type Hand, type TeamId, type Vec3 } from '../core/types';
import { GEARS } from '../data/gears';
import type { Combatant } from './combatant';
import { LAYER_WIRE, type World } from './world';

export interface Wire {
  id: number;
  ownerId: string;
  team: TeamId;
  a: Vec3;
  b: Vec3;
}

export type WireEvent = { type: 'wireRefused'; c: Combatant };

/** The wire's collider: wide enough to stand on, thin enough to read as a wire. */
const WIRE_WIDTH = 0.5;
const WIRE_THICK = 0.2;
/**
 * The line between the anchors is checked between points stood this far off each anchor, back toward where it
 * was aimed from, and pulled this far toward each other: never along or inside the surfaces they sit on.
 */
const ANCHOR_PULL = 0.3;
const MIN_LEN = 1;
/** Standing: this close to the wire sideways, and with the feet this close to its top. */
const STAND_SIDE = 0.6;
const STAND_HEIGHT = 0.3;
/** Sliding: the hands hang this far above the feet, the feet this far under the wire. */
const HANDS_UP = 1.8;
const HANG = 1.9;
/** At a wire's end the slider flies on at this fraction of the slide speed. */
const END_SPEED = 0.5;

const sub = (p: Vec3, q: Vec3): Vec3 => ({ x: p.x - q.x, y: p.y - q.y, z: p.z - q.z });
const dist = (p: Vec3, q: Vec3) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
const lerp = (p: Vec3, q: Vec3, t: number): Vec3 => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, z: p.z + (q.z - p.z) * t });

/** Where along a→b (0…1, clamped) the point nearest `p` lies. */
function nearestT(a: Vec3, b: Vec3, p: Vec3): number {
  const ab = sub(b, a);
  const l2 = ab.x * ab.x + ab.y * ab.y + ab.z * ab.z;
  if (l2 < 1e-9) return 0;
  const ap = sub(p, a);
  return Math.max(0, Math.min(1, (ap.x * ab.x + ap.y * ab.y + ap.z * ab.z) / l2));
}

/** The same, in the horizontal plane only. */
function nearestT2(a: Vec3, b: Vec3, p: Vec3): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-9) return 0;
  return Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2));
}

interface Slide {
  c: Combatant;
  wire: Wire;
  /** Metres from a. */
  s: number;
  dir: 1 | -1;
}

/**
 * Wires: two presses string one between the points aimed at. Anyone stands on a wire (its collider is on
 * LAYER_WIRE, which characters collide with and world raycasts ignore) or grabs one overhead and slides along it.
 */
export class WireSystem {
  readonly wires: Wire[] = [];
  private readonly colliders = new Map<number, { mesh: Mesh; agg: PhysicsAggregate }>();
  private readonly pend = new Map<string, { at: Vec3; off: Vec3; time: number }>();
  private readonly slides = new Map<string, Slide>();
  private readonly listeners = new Set<(e: WireEvent) => void>();
  private nextId = 1;

  constructor(private readonly world: World) {}

  on(fn: (e: WireEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** The first anchor of a wire being strung, or null. */
  pending(c: Combatant): Vec3 | null {
    return this.pend.get(c.id)?.at ?? null;
  }

  sliding(c: Combatant): boolean {
    return this.slides.has(c.id);
  }

  /**
   * On a press with a usable wire: the first press sets an anchor where the aim meets something within reach; the
   * second, within the pending time, strings the wire if it is short enough, clear, and paid for. A refused wire
   * is reported to listeners. A press that meets nothing does nothing.
   */
  handleUse(c: Combatant, hand: Hand, pressed: boolean, now: number): void {
    if (!pressed || c.isOut || usableGear(c.hands, hand, c.body, now) !== 'wire') return;
    const def = GEARS.wire;
    const eye = c.eye;
    const aim = forward(c.yaw, c.pitch);
    const hit = this.world.raycast(eye, { x: eye.x + aim.x * def.range, y: eye.y + aim.y * def.range, z: eye.z + aim.z * def.range });
    if (!hit.hit) return;
    const p = hit.point;
    const off = { x: p.x - aim.x * ANCHOR_PULL, y: p.y - aim.y * ANCHOR_PULL, z: p.z - aim.z * ANCHOR_PULL };
    const first = this.pend.get(c.id);
    if (!first || now - first.time > def.pendingSec) {
      this.pend.set(c.id, { at: p, off, time: now });
      return;
    }
    this.pend.delete(c.id);
    const a = first.at;
    const b = p;
    const len = dist(a, b);
    if (len < MIN_LEN || len > def.maxLen || this.blocked(first.off, off) || !spendGauge(c.body, def.cost)) {
      for (const fn of this.listeners) fn({ type: 'wireRefused', c });
      return;
    }
    const wire: Wire = { id: this.nextId++, ownerId: c.id, team: c.team, a, b };
    this.wires.push(wire);
    this.colliders.set(wire.id, this.makeCollider(wire));
    const mine = this.wires.filter((w) => w.ownerId === c.id);
    if (mine.length > def.maxCount) this.removeWire(mine[0]);
  }

  /** Grabs the nearest wire within reach of the hands, sliding toward the end faced; grabbing again lets go. */
  grab(c: Combatant): void {
    if (c.isOut) return;
    const held = this.slides.get(c.id);
    if (held) {
      this.letGo(held, END_SPEED);
      return;
    }
    const f = c.feet;
    const hands = { x: f.x, y: f.y + HANDS_UP, z: f.z };
    let best: { wire: Wire; t: number; d: number } | null = null;
    for (const w of this.wires) {
      const t = nearestT(w.a, w.b, hands);
      const d = dist(lerp(w.a, w.b, t), hands);
      if (d <= GEARS.wire.grabRange && (!best || d < best.d)) best = { wire: w, t, d };
    }
    if (!best) return;
    const w = best.wire;
    const fw = forward(c.yaw);
    const dir = fw.x * (w.b.x - w.a.x) + fw.z * (w.b.z - w.a.z) >= 0 ? 1 : -1;
    const slide: Slide = { c, wire: w, s: best.t * dist(w.a, w.b), dir };
    this.slides.set(c.id, slide);
    c.wireAssist = null;
    c.attach(this.hangAt(slide));
  }

  /**
   * Lapses old anchors, moves sliders (letting go at an end, on a jump, or when out), and sets the standing assist
   * for everyone else.
   */
  tick(dt: number, now: number, all: Combatant[]): void {
    for (const [id, p] of this.pend) if (now - p.time > GEARS.wire.pendingSec) this.pend.delete(id);

    for (const slide of [...this.slides.values()]) {
      const { c, wire } = slide;
      if (c.isOut) {
        this.slides.delete(c.id);
        continue;
      }
      if (c.intent.jump) {
        this.letGo(slide, END_SPEED);
        continue;
      }
      const len = dist(wire.a, wire.b);
      slide.s += slide.dir * GEARS.wire.slideSpeed * dt;
      if (slide.s <= 0 || slide.s >= len) {
        slide.s = Math.max(0, Math.min(len, slide.s));
        c.attach(this.hangAt(slide));
        this.letGo(slide, END_SPEED);
        continue;
      }
      c.attach(this.hangAt(slide));
    }

    for (const c of all) {
      if (c.isOut || this.slides.has(c.id)) continue;
      c.wireAssist = c.grounded ? this.standingOn(c.feet) : null;
    }
  }

  /** Removes every wire `ownerId` strung (and its pending anchor). */
  removeOwnedBy(ownerId: string): void {
    this.pend.delete(ownerId);
    for (const w of this.wires.filter((x) => x.ownerId === ownerId)) this.removeWire(w);
  }

  /** Frees every wire collider. */
  dispose(): void {
    for (const w of [...this.wires]) this.removeWire(w);
    this.pend.clear();
    this.slides.clear();
    this.listeners.clear();
  }

  /** Whether something stands between two stood-off anchor points (see ANCHOR_PULL). */
  private blocked(a: Vec3, b: Vec3): boolean {
    const len = dist(a, b);
    if (len <= 2 * ANCHOR_PULL) return false;
    const k = ANCHOR_PULL / len;
    return this.world.raycast(lerp(a, b, k), lerp(a, b, 1 - k)).hit;
  }

  private makeCollider(w: Wire): { mesh: Mesh; agg: PhysicsAggregate } {
    const d = sub(w.b, w.a);
    const len = Math.hypot(d.x, d.y, d.z);
    const mesh = CreateBox(`wire-${w.id}`, { width: WIRE_WIDTH, height: WIRE_THICK, depth: len }, this.world.scene);
    const mid = lerp(w.a, w.b, 0.5);
    mesh.position.set(mid.x, mid.y, mid.z);
    // Local z along the wire: yaw about y, then tilt about x (negative tilts +z upward).
    mesh.rotation.set(-Math.atan2(d.y, Math.hypot(d.x, d.z)), Math.atan2(d.x, d.z), 0);
    mesh.isVisible = false;
    mesh.isPickable = false;
    mesh.computeWorldMatrix(true);
    const agg = new PhysicsAggregate(mesh, PhysicsShapeType.BOX, { mass: 0 }, this.world.scene);
    agg.shape.filterMembershipMask = LAYER_WIRE;
    return { mesh, agg };
  }

  private removeWire(w: Wire): void {
    const i = this.wires.indexOf(w);
    if (i >= 0) this.wires.splice(i, 1);
    const col = this.colliders.get(w.id);
    if (col) {
      col.agg.dispose();
      col.mesh.dispose();
      this.colliders.delete(w.id);
    }
    for (const slide of [...this.slides.values()]) if (slide.wire === w) this.letGo(slide, 0);
  }

  /** Ends a slide; a slider still in flies on along the wire at `speedFactor` of the slide speed. */
  private letGo(slide: Slide, speedFactor: number): void {
    this.slides.delete(slide.c.id);
    if (slide.c.isOut) return;
    const { a, b } = slide.wire;
    const len = dist(a, b) || 1;
    const v = slide.dir * GEARS.wire.slideSpeed * speedFactor;
    slide.c.detach({ x: ((b.x - a.x) / len) * v, y: ((b.y - a.y) / len) * v, z: ((b.z - a.z) / len) * v });
  }

  private hangAt(slide: Slide): Vec3 {
    const { a, b } = slide.wire;
    const p = lerp(a, b, slide.s / (dist(a, b) || 1));
    return { x: p.x, y: p.y - HANG, z: p.z };
  }

  /** The horizontal direction of a wire `feet` stand on, or null. */
  private standingOn(feet: Vec3): Vec3 | null {
    for (const w of this.wires) {
      const t = nearestT2(w.a, w.b, feet);
      const p = lerp(w.a, w.b, t);
      if (Math.hypot(feet.x - p.x, feet.z - p.z) > STAND_SIDE) continue;
      if (Math.abs(feet.y - (p.y + WIRE_THICK / 2)) > STAND_HEIGHT) continue;
      const h = Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z);
      if (h < 1e-6) continue;
      return { x: (w.b.x - w.a.x) / h, y: 0, z: (w.b.z - w.a.z) / h };
    }
    return null;
  }
}
