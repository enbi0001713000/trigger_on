import type { Scene } from '@babylonjs/core/scene.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder.js';
import { CreateTube } from '@babylonjs/core/Meshes/Builders/tubeBuilder.js';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder.js';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder.js';
import { forward, type TeamId, type Vec3 } from '../core/types';
import { ballisticPoints } from '../core/ballistics';
import { usableGear } from '../core/loadout';
import { GEARS, type GearId } from '../data/gears';
import type { Combatant } from '../sim/combatant';
import type { Blast, Flash } from '../sim/combat';
import type { MatchSim } from '../sim/match';
import { PAD_RADIUS } from '../sim/support';
import { FIXED_DT } from '../sim/stepper';
import { TEAM_COLORS } from './palette';

/** Seconds a sniper line or blade arc stays drawn. */
export const FLASH_SEC: Partial<Record<GearId, number>> = { blade: 0.12, lance: 0.15, throwDagger: 0.1 };
const SHOT_COLOR: Partial<Record<GearId, string>> = {
  straightShot: '#ffe066',
  homingShot: '#ff9a3c',
  arcShot: '#7dffb0',
  blastShot: '#ff6b6b',
  throwDagger: '#e8fbff',
  sniperRifle: '#ffffff',
  fastSniper: '#d8f4ff',
  heavySniper: '#ffd0f0',
};
const BLADE_ARC_DEG = 50;
const BLAST_COLOR = '#ff9a3c';
/** Seconds a blast takes to grow and fade (the sim keeps it 0.4 s). */
const BLAST_SEC = 0.35;
/** A shot's streak: at most this long behind the ball, so it reads the same at any frame rate. */
export const STREAK_MAX = 2.5;
/** A sniper round's tracer. */
const TRACER_LEN = 3;
/**
 * A thrown dagger: a short glowing blade (the in-hand dagger's size) with a short trail. It leaves the hand upright
 * and tumbles end over end, DAGGER_SPIN radians per metre, in the upright plane of its flight, so its length shows
 * from behind (the thrower's camera) as well as from the side.
 */
const DAGGER_SIZE = { width: 0.08, height: 0.45, depth: 0.02 };
const DAGGER_TRAIL = 0.8;
const DAGGER_SPIN = 0.35;
const UP = new Vector3(0, 1, 0);

const toV = (p: Vec3) => new Vector3(p.x, p.y, p.z);

/**
 * Orients a blade (long axis local y, width local x) flying along unit `dir`: upright at angle 0, turned `angle`
 * radians forward about the horizontal axis across its flight.
 */
function tumble(dir: Vector3, angle: number, out: Quaternion): void {
  let up = UP.subtract(dir.scale(Vector3.Dot(UP, dir)));
  if (up.lengthSquared() < 1e-6) up = new Vector3(0, 0, 1).subtract(dir.scale(dir.z));
  up.normalize();
  const axis = up.scale(Math.cos(angle)).addInPlace(dir.scale(Math.sin(angle)));
  const across = Vector3.Cross(up, dir).normalize();
  Quaternion.RotationQuaternionFromAxisToRef(across, axis, Vector3.Cross(across, axis), out);
}

interface ShotFx {
  /** The shot's head: a ball, or a blade for a thrown dagger. */
  ball: Mesh;
  kind: 'ball' | 'blade';
  streak: Mesh;
  length: number;
  /** Unit flight direction last drawn. */
  dir: Vector3;
}

/** The arc guide's drawn line keeps one point in this many of the sim-step path. */
const AIM_LINE_EVERY = 3;

/** Projectiles, sniper lines, blade arcs, shields and jump pads, mirrored from the sim each frame. */
export class EffectsView {
  private readonly shots = new Map<number, ShotFx>();
  private readonly flashes = new Map<Flash, Mesh | null>();
  private readonly shields = new Map<string, Mesh>();
  private readonly pads = new Map<number, Mesh>();
  private readonly mats = new Map<string, StandardMaterial>();
  private readonly blasts = new Map<Blast, Mesh>();
  private readonly wireLines = new Map<number, Mesh>();
  private readonly markers = new Map<string, Mesh>();
  private aimLine: Mesh | null = null;
  private aimRing: Mesh | null = null;
  private landing: Vec3 | null = null;

  constructor(
    private readonly scene: Scene,
    private readonly sim: MatchSim,
  ) {}

  update(): void {
    this.updateShots();
    this.updateFlashes();
    this.updateShields();
    this.updatePads();
    this.updateBlasts();
    this.updateWires();
  }

  wireCounts(): { wires: number; markers: number } {
    return { wires: this.wireLines.size, markers: this.markers.size };
  }

  /** Each wire as a thin bright line in its team's colour; a small marker at each pending first anchor. */
  private updateWires(): void {
    const live = new Set<number>();
    for (const w of this.sim.wires.wires) {
      live.add(w.id);
      if (this.wireLines.has(w.id)) continue;
      const line = CreateTube(`wire-line-${w.id}`, { path: [toV(w.a), toV(w.b)], radius: 0.04, tessellation: 6 }, this.scene);
      line.material = this.glowMat(`wire-${w.team}`, TEAM_COLORS[w.team]);
      line.isPickable = false;
      this.wireLines.set(w.id, line);
    }
    for (const [id, m] of this.wireLines) {
      if (live.has(id)) continue;
      m.dispose();
      this.wireLines.delete(id);
    }
    const pending = new Set<string>();
    for (const c of this.sim.combatants) {
      const at = this.sim.wires.pending(c);
      if (!at) continue;
      pending.add(c.id);
      let m = this.markers.get(c.id);
      if (!m) {
        m = CreateSphere(`wire-mark-${c.id}`, { diameter: 0.35, segments: 8 }, this.scene);
        m.material = this.glowMat(`wire-${c.team}`, TEAM_COLORS[c.team]);
        m.isPickable = false;
        this.markers.set(c.id, m);
      }
      m.position.set(at.x, at.y, at.z);
    }
    for (const [id, m] of this.markers) {
      if (pending.has(id)) continue;
      m.dispose();
      this.markers.delete(id);
    }
  }

  blastCount(): number {
    return this.blasts.size;
  }

  /** The drawn diameter and visibility of the i-th live blast (for tests). */
  blastLook(i: number): { size: number; visibility: number } | null {
    const m = [...this.blasts.values()][i];
    return m ? { size: m.scaling.x, visibility: m.visibility } : null;
  }

  /** Each blast grows from 40% to its full reach while fading out over its life. */
  private updateBlasts(): void {
    const now = this.sim.time;
    const current = new Set(this.sim.combat.blasts);
    for (const b of current) {
      if (this.blasts.has(b)) continue;
      const m = CreateSphere('blast', { diameter: 1, segments: 10 }, this.scene);
      m.material = this.glowMat('blast', BLAST_COLOR, 0.6);
      m.isPickable = false;
      m.position.set(b.pos.x, b.pos.y, b.pos.z);
      this.blasts.set(b, m);
    }
    for (const [b, m] of this.blasts) {
      if (!current.has(b)) {
        m.dispose();
        this.blasts.delete(b);
        continue;
      }
      const k = Math.min(1, Math.max(0, (now - b.time) / BLAST_SEC));
      m.scaling.setAll(2 * b.r * (0.4 + 0.6 * k));
      m.visibility = 1 - k;
    }
  }

  /**
   * The arc shot's flight path from `c`'s eye as a thin line, and a ring where it meets the world: the same arc the
   * sim will launch (for the player, toward the crosshair). Drawn only while `c` can fire an arc shot from either
   * hand; pass null to hide it.
   */
  updateAim(c: Combatant | null): void {
    const now = this.sim.time;
    const armed = c && (usableGear(c.hands, 'right', c.body, now) === 'arcShot' || usableGear(c.hands, 'left', c.body, now) === 'arcShot');
    if (!c || !armed) {
      this.landing = null;
      this.aimLine?.setEnabled(false);
      this.aimRing?.setEnabled(false);
      return;
    }
    const def = GEARS.arcShot;
    // The arc the shot will fly (toward the crosshair for the player), stepped as the sim steps it.
    const aim = this.sim.combat.launchAim(c, 'arcShot', c.eye, this.sim.combatants);
    const pts = ballisticPoints(c.eye, forward(aim.yaw, aim.pitch), def.projectileSpeed, def.gravity, def.range, FIXED_DT);
    const path: Vec3[] = [pts[0]];
    this.landing = null;
    for (let i = 1; i < pts.length; i++) {
      const hit = this.sim.world.raycast(pts[i - 1], pts[i]);
      if (hit.hit) {
        path.push(hit.point);
        this.landing = hit.point;
        break;
      }
      // Every third point is enough for the drawn line; the raycasts above use them all.
      if (i % AIM_LINE_EVERY === 0 || i === pts.length - 1) path.push(pts[i]);
    }
    this.aimLine?.dispose();
    this.aimLine = CreateTube('arc-aim', { path: path.map(toV), radius: 0.025, tessellation: 4 }, this.scene);
    this.aimLine.material = this.glowMat('arc-aim', SHOT_COLOR.arcShot!, 0.5);
    this.aimLine.isPickable = false;
    if (!this.aimRing) {
      this.aimRing = CreateTorus('arc-ring', { diameter: 1.2, thickness: 0.06, tessellation: 24 }, this.scene);
      this.aimRing.material = this.glowMat('arc-aim', SHOT_COLOR.arcShot!, 0.5);
      this.aimRing.isPickable = false;
    }
    if (this.landing) {
      this.aimRing.position.set(this.landing.x, this.landing.y + 0.05, this.landing.z);
      this.aimRing.setEnabled(true);
    } else {
      this.aimRing.setEnabled(false);
    }
  }

  /** Where the drawn arc aim line meets the world, or null when none is drawn (for tests). */
  aimLanding(): Vec3 | null {
    return this.landing;
  }

  /** The drawn streak length of a live projectile (for tests). */
  streakLength(id: number): number {
    return this.shots.get(id)?.length ?? -1;
  }

  /** How a projectile is drawn, with a blade's long axis and width axis in the world (for tests). */
  shotLook(id: number): { kind: 'ball' | 'blade'; axis: Vec3; width: Vec3 } | null {
    const fx = this.shots.get(id);
    if (!fx) return null;
    const q = fx.ball.rotationQuaternion ?? Quaternion.Identity();
    const axis = UP.applyRotationQuaternion(q);
    const width = new Vector3(1, 0, 0).applyRotationQuaternion(q);
    return { kind: fx.kind, axis: { x: axis.x, y: axis.y, z: axis.z }, width: { x: width.x, y: width.y, z: width.z } };
  }

  counts(): { projectiles: number; flashes: number; shields: number; pads: number } {
    let flashes = 0;
    for (const m of this.flashes.values()) if (m) flashes++;
    return { projectiles: this.shots.size, flashes, shields: this.shields.size, pads: this.pads.size };
  }

  private glowMat(key: string, hex: string, alpha = 1): StandardMaterial {
    let m = this.mats.get(key);
    if (!m) {
      m = new StandardMaterial(`fx-${key}`, this.scene);
      const col = Color3.FromHexString(hex);
      m.emissiveColor = col;
      m.diffuseColor = col;
      m.disableLighting = true;
      m.alpha = alpha;
      m.backFaceCulling = false;
      this.mats.set(key, m);
    }
    return m;
  }

  private updateShots(): void {
    const live = new Set<number>();
    for (const p of this.sim.combat.projectiles) {
      if (!p.alive) continue;
      live.add(p.id);
      let fx = this.shots.get(p.id);
      if (!fx) {
        const hex = SHOT_COLOR[p.gear] ?? '#ffe066';
        const kind = p.gear === 'throwDagger' ? 'blade' : 'ball';
        const ball =
          kind === 'blade'
            ? CreateBox(`shot-${p.id}`, DAGGER_SIZE, this.scene)
            : CreateSphere(`shot-${p.id}`, { diameter: 0.2, segments: 6 }, this.scene);
        ball.material = this.glowMat(`shot-${p.gear}`, hex);
        ball.isPickable = false;
        if (kind === 'blade') ball.rotationQuaternion = new Quaternion();
        const streak = CreateCylinder(`streak-${p.id}`, { height: 1, diameter: 0.08, tessellation: 6 }, this.scene);
        streak.material = this.glowMat(`streak-${p.gear}`, hex, 0.55);
        streak.isPickable = false;
        streak.rotationQuaternion = new Quaternion();
        fx = { ball, kind, streak, length: 0, dir: UP.clone() };
        this.shots.set(p.id, fx);
      }
      fx.ball.position.set(p.pos.x, p.pos.y, p.pos.z);
      const speed = Math.hypot(p.vel.x, p.vel.y, p.vel.z);
      const cap = GEARS[p.gear].kind === 'sniper' ? TRACER_LEN : fx.kind === 'blade' ? DAGGER_TRAIL : STREAK_MAX;
      fx.length = Math.min(p.travelled, cap);
      if (speed > 0) {
        fx.dir.set(p.vel.x / speed, p.vel.y / speed, p.vel.z / speed);
        if (fx.kind === 'blade') tumble(fx.dir, p.travelled * DAGGER_SPIN, fx.ball.rotationQuaternion!);
      }
      if (speed > 0 && fx.length > 0.01) {
        const dir = fx.dir;
        Quaternion.FromUnitVectorsToRef(UP, dir, fx.streak.rotationQuaternion!);
        fx.streak.position.set(p.pos.x - dir.x * fx.length * 0.5, p.pos.y - dir.y * fx.length * 0.5, p.pos.z - dir.z * fx.length * 0.5);
        fx.streak.scaling.y = fx.length;
        fx.streak.setEnabled(true);
      } else {
        fx.streak.setEnabled(false);
      }
    }
    for (const [id, fx] of this.shots) {
      if (live.has(id)) continue;
      fx.streak.dispose();
      fx.ball.dispose();
      this.shots.delete(id);
    }
  }

  private updateFlashes(): void {
    const now = this.sim.time;
    const current = new Set(this.sim.combat.flashes);
    for (const f of current) {
      if (this.flashes.has(f)) continue;
      const life = FLASH_SEC[f.gear] ?? 0.12;
      this.flashes.set(f, now - f.time < life ? this.makeFlash(f) : null);
    }
    for (const [f, mesh] of this.flashes) {
      const life = FLASH_SEC[f.gear] ?? 0.12;
      if (!current.has(f)) {
        mesh?.dispose();
        this.flashes.delete(f);
      } else if (mesh && now - f.time >= life) {
        mesh.dispose();
        this.flashes.set(f, null);
      } else if (mesh) {
        mesh.visibility = 1 - (now - f.time) / life;
      }
    }
  }

  private makeFlash(f: Flash): Mesh {
    let path: Vector3[];
    let radius: number;
    let mat: StandardMaterial;
    if (f.gear === 'blade' || f.gear === 'throwDagger') {
      const d = { x: f.to.x - f.from.x, y: f.to.y - f.from.y, z: f.to.z - f.from.z };
      const len = Math.hypot(d.x, d.y, d.z) || 1;
      const yaw = Math.atan2(d.x, d.z);
      const pitch = Math.asin(Math.max(-1, Math.min(1, d.y / len)));
      path = [];
      for (let a = -BLADE_ARC_DEG; a <= BLADE_ARC_DEG; a += 10) {
        const dir = forward(yaw + (a * Math.PI) / 180, pitch);
        path.push(new Vector3(f.from.x + dir.x * len, f.from.y + dir.y * len, f.from.z + dir.z * len));
      }
      radius = f.gear === 'blade' ? 0.05 : 0.03;
      mat = this.glowMat('blade', '#ffffff', 0.9);
    } else if (f.gear === 'lance') {
      path = [toV(f.from), toV(f.to)];
      radius = 0.06;
      mat = this.glowMat('blade', '#ffffff', 0.9);
    } else {
      path = [toV(f.from), toV(f.to)];
      radius = 0.035;
      mat = this.glowMat('sniper', '#e0f4ff', 0.9);
    }
    const tube = CreateTube('flash', { path, radius, tessellation: 6, cap: Mesh.CAP_ALL }, this.scene);
    tube.material = mat;
    tube.isPickable = false;
    return tube;
  }

  private updateShields(): void {
    const live = new Set<string>();
    for (const b of this.sim.support.blockers(this.sim.combatants, this.sim.time)) {
      const id = b.owner.id;
      live.add(id);
      let disc = this.shields.get(id);
      if (!disc) {
        disc = CreateDisc(`shield-${id}`, { radius: b.r, tessellation: 32, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
        disc.material = this.teamMat('shield', b.owner.team, 0.4);
        disc.isPickable = false;
        this.shields.set(id, disc);
      }
      disc.position.set(b.center.x, b.center.y, b.center.z);
      disc.lookAt(new Vector3(b.center.x + b.normal.x, b.center.y + b.normal.y, b.center.z + b.normal.z));
    }
    for (const [id, disc] of this.shields) {
      if (live.has(id)) continue;
      disc.dispose();
      this.shields.delete(id);
    }
  }

  private updatePads(): void {
    const live = new Set<number>();
    for (const pad of this.sim.support.pads) {
      live.add(pad.id);
      if (this.pads.has(pad.id)) continue;
      const m = CreateCylinder(`pad-${pad.id}`, { diameter: PAD_RADIUS * 2, height: 0.12, tessellation: 24 }, this.scene);
      m.position.set(pad.pos.x, pad.pos.y + 0.08, pad.pos.z);
      m.material = this.teamMat('pad', pad.team, 0.8);
      m.isPickable = false;
      this.pads.set(pad.id, m);
    }
    for (const [id, m] of this.pads) {
      if (live.has(id)) continue;
      m.dispose();
      this.pads.delete(id);
    }
  }

  private teamMat(kind: string, team: TeamId, alpha: number): StandardMaterial {
    const hex = Color3.Lerp(Color3.FromHexString(TEAM_COLORS[team]), Color3.White(), 0.25).toHexString();
    return this.glowMat(`${kind}-${team}`, hex, alpha);
  }
}
