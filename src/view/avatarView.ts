import type { Scene } from '@babylonjs/core/scene.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder.js';
import { CreateCapsule } from '@babylonjs/core/Meshes/Builders/capsuleBuilder.js';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { usableGear } from '../core/loadout';
import type { Hand, LimbId, PartId, TeamId, Vec3 } from '../core/types';
import { GEARS, type GearId } from '../data/gears';
import type { Combatant } from '../sim/combatant';
import { TEAM_COLORS } from './palette';
import { outline, toonMaterial } from './toon';

/** How long the light pillar of a forced return stays up. */
export const PILLAR_SEC = 0.6;
const PILLAR_HEIGHT = 40;
/** A cloaked figure's visibility to others, and to the camera watching it. */
const CLOAK_OTHERS = 0.12;
const CLOAK_WATCHED = 0.5;
const SKIN = '#d9b49a';
const VISOR = '#20232c';
const LIMBS: LimbId[] = ['armL', 'armR', 'legL', 'legR'];
/** Radians of limb swing per metre walked. */
const STRIDE = 2.6;
/** Seconds a blade swing takes to sweep across. */
export const SWING_SEC = 0.25;
const BLADE_LEN = 0.9;
/** Length of the light drawn for each hand-held blade gear (the lance has its own spear). */
const MELEE_LEN: Partial<Record<GearId, number>> = { blade: BLADE_LEN, throwDagger: 0.45 };
/** The lance: a thin shaft of light gripped SPEAR_GRIP from its butt, and a four-sided head (1.8 m in all). */
const SPEAR_SHAFT = 1.5;
const SPEAR_HEAD = 0.3;
const SPEAR_GRIP = 0.4;
/**
 * A drawn lance is held at the waist with the arm out to the side (LANCE_SPREAD), pointing straight forward with its
 * tip raised LANCE_TILT: beside the arm, it shows from the camera behind the shoulder instead of hiding behind the
 * arm and body. A thrust raises the arm toward LANCE_THRUST_PITCH, levels the spear and slides it LANCE_PUSH forward
 * and back over SWING_SEC.
 */
const LANCE_HOLD_PITCH = -0.5;
const LANCE_THRUST_PITCH = -1.1;
const LANCE_SPREAD = 0.45;
const LANCE_PUSH = 0.5;
const LANCE_TILT = 0.3;
const SPEAR_AXIS = new Vector3(0, -1, 0);
/** Pale blue-white; the glow layer haloes it in the same colour. */
const BLADE_CORE = '#d6f0ff';
/**
 * Arm and wrist angles (radians) holding a drawn blade low at the side, and during a swing. Negative x is
 * forward; z (mirrored for the left hand) turns outward, so the blade shows beside the body from behind.
 */
const HOLD_PITCH = -0.25;
const HOLD_SPREAD = 0.3;
const HOLD_WRIST = -0.35;
const HOLD_WRIST_SPREAD = 0.3;
const SWING_PITCH = -1.35;
const SWING_WRIST = -0.2;
const SWING_YAW = 1.2;
/**
 * The dagger throw: an armed throw holds the arm up over the head and a little back; on release the arm snaps
 * down forward over THROW_SEC, with no sideways sweep, and the dagger leaves the hand for DAGGER_HIDE_SEC.
 */
export const THROW_SEC = 0.25;
export const DAGGER_HIDE_SEC = 0.3;
const WINDUP_PITCH = -3.4;
const WINDUP_WRIST = -0.4;
const WINDUP_SPREAD = 0.2;
const THROW_END_PITCH = -1.0;
const ARM_OF: Record<Hand, LimbId> = { right: 'armR', left: 'armL' };

const shared = new WeakMap<Scene, Map<string, Material>>();
function mat(scene: Scene, key: string, hex: string): Material {
  let byKey = shared.get(scene);
  if (!byKey) shared.set(scene, (byKey = new Map()));
  let m = byKey.get(key);
  if (!m) byKey.set(key, (m = toonMaterial(scene, `avatar-${key}`, hex)));
  return m;
}

/** The glowing blade material, one per scene: lit by nothing, picked up by the glow layer. */
const bladeMats = new WeakMap<Scene, StandardMaterial>();
function bladeMat(scene: Scene): StandardMaterial {
  let m = bladeMats.get(scene);
  if (!m) {
    m = new StandardMaterial('avatar-blade', scene);
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveColor = Color3.FromHexString(BLADE_CORE);
    m.disableLighting = true;
    bladeMats.set(scene, m);
  }
  return m;
}

function darker(hex: string, k: number): string {
  return Color3.FromHexString(hex).scale(k).toHexString();
}

/** A primitive figure in team colours, posed from the combatant each frame. */
export class AvatarView {
  readonly root: TransformNode;
  readonly parts: Record<PartId, Mesh>;
  /** A blade of light per hand, shown while that hand's usable gear is the blade. */
  readonly blades: Record<Hand, Mesh>;
  /** A spear of light per hand (shaft and head), shown while that hand's usable gear is the lance. */
  readonly spears: Record<Hand, TransformNode>;
  readonly pivots: Record<LimbId, TransformNode>;
  pillar: Mesh | null = null;

  private readonly wrists: Record<Hand, TransformNode>;
  private readonly spearParts: Record<Hand, { shaft: Mesh; head: Mesh }>;
  private readonly meshes: Mesh[];
  /** The camera's fade (setOpacity). */
  private opacity = 1;
  /** The cloak's ceiling on visibility: 1 when uncloaked. */
  private cloakCap = 1;
  private shown = 1;
  private outAt: number | null = null;
  private done = false;
  private walked = 0;
  private last: { x: number; z: number } | null = null;

  constructor(
    private readonly scene: Scene,
    private readonly c: Combatant,
    private readonly clock: () => number = () => performance.now() / 1000,
    /** Whether `hand` holds an armed dagger throw (released now, it would throw). */
    private readonly armed: (hand: Hand) => boolean = () => false,
  ) {
    const team = TEAM_COLORS[c.team];
    const bodyMat = mat(scene, `body-${c.team}`, team);
    const legMat = mat(scene, `leg-${c.team}`, darker(team, 0.7));
    const skinMat = mat(scene, 'skin', SKIN);
    const visorMat = mat(scene, 'visor', VISOR);

    this.root = new TransformNode(`avatar-${c.id}`, scene);

    const head = CreateSphere(`${c.id}-head`, { diameter: 0.3, segments: 12 }, scene);
    head.position.y = 1.62;
    head.material = skinMat;
    const visor = CreateBox(`${c.id}-visor`, { width: 0.22, height: 0.07, depth: 0.08 }, scene);
    visor.position.set(0, 0.02, 0.12);
    visor.material = visorMat;
    visor.parent = head;

    const torso = CreateCapsule(`${c.id}-torso`, { height: 0.81, radius: 0.22, tessellation: 12 }, scene);
    torso.position.y = 1.235;
    torso.material = bodyMat;

    const limb = (id: LimbId, x: number, top: number, length: number, r: number, m: Material): Mesh => {
      const pivot = new TransformNode(`${c.id}-${id}-pivot`, scene);
      pivot.position.set(x, top, 0);
      pivot.parent = this.root;
      const mesh = CreateCapsule(`${c.id}-${id}`, { height: length + r * 2, radius: r, tessellation: 8 }, scene);
      mesh.position.y = -length / 2;
      mesh.material = m;
      mesh.parent = pivot;
      pivots[id] = pivot;
      return mesh;
    };
    const pivots = {} as Record<LimbId, TransformNode>;
    this.parts = {
      head,
      torso,
      armR: limb('armR', 0.3, 1.45, 0.6, 0.07, bodyMat),
      armL: limb('armL', -0.3, 1.45, 0.6, 0.07, bodyMat),
      legR: limb('legR', 0.12, 0.9, 0.85, 0.09, legMat),
      legL: limb('legL', -0.12, 0.9, 0.85, 0.09, legMat),
    };
    this.pivots = pivots;
    head.parent = this.root;
    torso.parent = this.root;

    // A wrist at each arm's end holds a straight blade of light, continuing the arm and tilted forward.
    const blade = (hand: Hand): [TransformNode, Mesh] => {
      const wrist = new TransformNode(`${c.id}-${hand}-wrist`, scene);
      wrist.position.y = -0.64;
      wrist.parent = pivots[ARM_OF[hand]];
      const b = CreateBox(`${c.id}-${hand}-blade`, { width: 0.08, height: BLADE_LEN, depth: 0.02 }, scene);
      b.position.y = -(0.05 + BLADE_LEN / 2);
      b.material = bladeMat(scene);
      b.isPickable = false;
      b.parent = wrist;
      b.setEnabled(false);
      return [wrist, b];
    };
    const [wristR, bladeR] = blade('right');
    const [wristL, bladeL] = blade('left');
    this.wrists = { right: wristR, left: wristL };
    this.blades = { right: bladeR, left: bladeL };

    // The lance's spear also continues the arm from the wrist (local −y), its butt SPEAR_GRIP behind the hand.
    const spear = (hand: Hand): [TransformNode, { shaft: Mesh; head: Mesh }] => {
      const node = new TransformNode(`${c.id}-${hand}-spear`, scene);
      node.parent = this.wrists[hand];
      const shaft = CreateCylinder(`${c.id}-${hand}-shaft`, { height: SPEAR_SHAFT, diameter: 0.05, tessellation: 6 }, scene);
      shaft.position.y = SPEAR_GRIP - SPEAR_SHAFT / 2;
      const head = CreateCylinder(`${c.id}-${hand}-spearhead`, { height: SPEAR_HEAD, diameterTop: 0.14, diameterBottom: 0, tessellation: 4 }, scene);
      head.position.y = SPEAR_GRIP - SPEAR_SHAFT - SPEAR_HEAD / 2;
      for (const m of [shaft, head]) {
        m.material = bladeMat(scene);
        m.isPickable = false;
        m.parent = node;
      }
      node.setEnabled(false);
      return [node, { shaft, head }];
    };
    const [spearR, partsR] = spear('right');
    const [spearL, partsL] = spear('left');
    this.spears = { right: spearR, left: spearL };
    this.spearParts = { right: partsR, left: partsL };
    this.meshes = [...Object.values(this.parts), visor, bladeR, bladeL, partsR.shaft, partsR.head, partsL.shaft, partsL.head];
    for (const m of Object.values(this.parts)) outline(m, 0.02);
    this.update();
  }

  update(): void {
    if (this.done) return;
    const c = this.c;
    if (c.isOut) {
      this.updateOut();
      return;
    }
    const f = c.feet;
    this.root.position.set(f.x, f.y, f.z);
    this.root.rotation.y = c.yaw;
    for (const id of LIMBS) this.parts[id].setEnabled(!c.body.limbs[id].lost);

    // Swing the limbs with the distance walked on the ground.
    if (this.last && c.grounded) this.walked += Math.hypot(f.x - this.last.x, f.z - this.last.z);
    this.last = { x: f.x, z: f.z };
    const swing = c.grounded ? Math.sin(this.walked * STRIDE) * 0.6 : 0.35;
    this.pivots.legR.rotation.x = swing;
    this.pivots.legL.rotation.x = c.grounded ? -swing : -0.2;
    this.pivots.armR.rotation.x = c.grounded ? -swing * 0.6 : -0.5;
    this.pivots.armL.rotation.x = c.grounded ? swing * 0.6 : -0.5;
    this.poseBlades();
  }

  /** Length of the light in `hand` (blade 0.9 m, dagger 0.45 m). */
  bladeLength(hand: Hand): number {
    return BLADE_LEN * this.blades[hand].scaling.y;
  }

  /** World positions of the spear's tip and butt in `hand`, as last posed (for tests). */
  spearEnds(hand: Hand): { tip: Vec3; butt: Vec3 } {
    const { shaft, head } = this.spearParts[hand];
    const at = (m: Mesh, y: number): Vec3 => {
      const chain: TransformNode[] = [];
      for (let n: TransformNode | null = m; n; n = n.parent as TransformNode | null) chain.unshift(n);
      for (const n of chain) n.computeWorldMatrix(true);
      const p = Vector3.TransformCoordinates(new Vector3(0, y, 0), m.getWorldMatrix());
      return { x: p.x, y: p.y, z: p.z };
    };
    return { tip: at(head, -SPEAR_HEAD / 2), butt: at(shaft, SPEAR_SHAFT / 2) };
  }

  /**
   * A drawn melee gear (blade, lance, dagger) is held low at the side; for SWING_SEC after a swing it sweeps
   * across (right hand right to left). A dagger also winds up while a throw is armed and plays the throw.
   */
  private poseBlades(): void {
    const c = this.c;
    const now = this.clock();
    for (const hand of ['right', 'left'] as const) {
      const gear = usableGear(c.hands, hand, c.body, now);
      const length = gear ? MELEE_LEN[gear] : undefined;
      const drawn = length !== undefined;
      const isLance = gear === 'lance';
      this.spears[hand].setEnabled(isLance);
      const pivot = this.pivots[ARM_OF[hand]];
      const wrist = this.wrists[hand];
      const blade = this.blades[hand];
      const sinceThrow = now - c.thrownAt[hand];
      const dagger = gear === 'throwDagger';
      blade.setEnabled(drawn && !(dagger && sinceThrow >= 0 && sinceThrow < DAGGER_HIDE_SEC));
      if (drawn && blade.scaling.y !== length / BLADE_LEN) {
        blade.scaling.y = length / BLADE_LEN;
        blade.position.y = -(0.05 + length / 2);
      }
      pivot.rotation.y = 0;
      pivot.rotation.z = 0;
      wrist.rotation.x = 0;
      wrist.rotation.z = 0;
      wrist.rotationQuaternion = null;
      if (isLance) {
        this.poseLance(hand, now);
        continue;
      }
      if (!drawn) continue;
      const side = hand === 'right' ? 1 : -1;
      const readyAt = c.hands[hand].readyAt;
      const swungAt = readyAt - GEARS[gear!].cooldown;
      const k = (now - swungAt) / SWING_SEC;
      const threw = dagger && Math.abs(c.thrownAt[hand] - swungAt) < 1e-6;
      if (threw && sinceThrow >= 0 && sinceThrow <= THROW_SEC) {
        const e = 1 - (1 - sinceThrow / THROW_SEC) ** 2;
        pivot.rotation.x = WINDUP_PITCH + (THROW_END_PITCH - WINDUP_PITCH) * e;
        pivot.rotation.z = side * WINDUP_SPREAD * (1 - e);
      } else if (dagger && this.armed(hand)) {
        pivot.rotation.x = WINDUP_PITCH;
        pivot.rotation.z = side * WINDUP_SPREAD;
        wrist.rotation.x = WINDUP_WRIST;
      } else if (!threw && readyAt > 0 && k >= 0 && k <= 1) {
        pivot.rotation.x = SWING_PITCH;
        pivot.rotation.y = side * SWING_YAW * (1 - 2 * k);
        wrist.rotation.x = SWING_WRIST;
      } else {
        pivot.rotation.x = HOLD_PITCH;
        pivot.rotation.z = side * HOLD_SPREAD;
        wrist.rotation.x = HOLD_WRIST;
        wrist.rotation.z = side * HOLD_WRIST_SPREAD;
      }
    }
  }

  /** The spear out beside the body, forward, tip raised; a thrust extends the arm, levels it and pushes it out and back. */
  private poseLance(hand: Hand, now: number): void {
    const pivot = this.pivots[ARM_OF[hand]];
    const readyAt = this.c.hands[hand].readyAt;
    const k = (now - (readyAt - GEARS.lance.cooldown)) / SWING_SEC;
    const push = readyAt > 0 && k >= 0 && k <= 1 ? Math.sin(Math.PI * k) : 0;
    pivot.rotation.x = LANCE_HOLD_PITCH + (LANCE_THRUST_PITCH - LANCE_HOLD_PITCH) * push;
    pivot.rotation.z = (hand === 'right' ? 1 : -1) * LANCE_SPREAD;
    // The wrist undoes the arm's turn so the spear points where we want it in the figure's own frame.
    const tilt = LANCE_TILT * (1 - push);
    const aim = new Quaternion();
    Quaternion.FromUnitVectorsToRef(SPEAR_AXIS, new Vector3(0, Math.sin(tilt), Math.cos(tilt)), aim);
    const arm = Quaternion.RotationYawPitchRoll(pivot.rotation.y, pivot.rotation.x, pivot.rotation.z);
    this.wrists[hand].rotationQuaternion = Quaternion.Inverse(arm).multiply(aim);
    this.spears[hand].position.y = -LANCE_PUSH * push;
  }

  /** 1 = solid with outlines; below 1 the figure turns see-through (a camera close behind); 0 hides it. */
  setOpacity(a: number): void {
    this.opacity = Math.max(0, Math.min(1, a));
    this.applyVisibility();
  }

  /**
   * A cloaked figure is drawn nearly invisible (0.12), or half-visible (0.5) for the watched member, without
   * outlines. It only ever lowers what the camera fade allows.
   */
  setCloakView(watched: boolean): void {
    this.cloakCap = this.c.cloaked ? (watched ? CLOAK_WATCHED : CLOAK_OTHERS) : 1;
    this.applyVisibility();
  }

  private applyVisibility(): void {
    const v = Math.min(this.opacity, this.cloakCap);
    if (v === this.shown) return;
    this.shown = v;
    for (const m of this.meshes) m.visibility = v;
    for (const m of Object.values(this.parts)) m.renderOutline = v >= 1;
  }

  dispose(): void {
    this.pillar?.dispose(false, true);
    this.pillar = null;
    this.root.dispose();
    this.done = true;
  }

  private updateOut(): void {
    const now = this.clock();
    if (this.outAt === null) {
      this.outAt = now;
      for (const m of Object.values(this.parts)) m.setEnabled(false);
      for (const b of Object.values(this.blades)) b.setEnabled(false);
      for (const s of Object.values(this.spears)) s.setEnabled(false);
      this.pillar = this.makePillar(this.c.team);
    }
    const age = now - this.outAt;
    if (age >= PILLAR_SEC) {
      this.dispose();
      return;
    }
    const k = age / PILLAR_SEC;
    if (this.pillar) {
      (this.pillar.material as StandardMaterial).alpha = 0.85 * (1 - k);
      this.pillar.scaling.x = this.pillar.scaling.z = 1 - 0.6 * k;
    }
  }

  private makePillar(team: TeamId): Mesh {
    const f = this.c.feet;
    const p = CreateCylinder(`${this.c.id}-pillar`, { height: PILLAR_HEIGHT, diameter: 1.1, tessellation: 16 }, this.scene);
    p.position.set(f.x, f.y + PILLAR_HEIGHT / 2, f.z);
    const m = new StandardMaterial(`${this.c.id}-pillar-mat`, this.scene);
    const col = Color3.Lerp(Color3.FromHexString(TEAM_COLORS[team]), Color3.White(), 0.55);
    m.emissiveColor = col;
    m.diffuseColor = col;
    m.disableLighting = true;
    m.alpha = 0.85;
    m.backFaceCulling = false;
    p.material = m;
    p.isPickable = false;
    return p;
  }
}
