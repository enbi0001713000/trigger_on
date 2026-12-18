import type { Scene } from '@babylonjs/core/scene.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder.js';
import { CreateCapsule } from '@babylonjs/core/Meshes/Builders/capsuleBuilder.js';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import type { LimbId, PartId, TeamId } from '../core/types';
import type { Combatant } from '../sim/combatant';
import { TEAM_COLORS } from './palette';
import { outline, toonMaterial } from './toon';

/** How long the light pillar of a forced return stays up. */
export const PILLAR_SEC = 0.6;
const PILLAR_HEIGHT = 40;
const SKIN = '#d9b49a';
const VISOR = '#20232c';
const LIMBS: LimbId[] = ['armL', 'armR', 'legL', 'legR'];
/** Radians of limb swing per metre walked. */
const STRIDE = 2.6;

const shared = new WeakMap<Scene, Map<string, Material>>();
function mat(scene: Scene, key: string, hex: string): Material {
  let byKey = shared.get(scene);
  if (!byKey) shared.set(scene, (byKey = new Map()));
  let m = byKey.get(key);
  if (!m) byKey.set(key, (m = toonMaterial(scene, `avatar-${key}`, hex)));
  return m;
}

function darker(hex: string, k: number): string {
  return Color3.FromHexString(hex).scale(k).toHexString();
}

/** A primitive figure in team colours, posed from the combatant each frame. */
export class AvatarView {
  readonly root: TransformNode;
  readonly parts: Record<PartId, Mesh>;
  pillar: Mesh | null = null;

  private readonly pivots: Record<LimbId, TransformNode>;
  private readonly meshes: Mesh[];
  private opacity = 1;
  private outAt: number | null = null;
  private done = false;
  private walked = 0;
  private last: { x: number; z: number } | null = null;

  constructor(
    private readonly scene: Scene,
    private readonly c: Combatant,
    private readonly clock: () => number = () => performance.now() / 1000,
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
    this.meshes = [...Object.values(this.parts), visor];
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
  }

  /** 1 = solid with outlines; below 1 the figure turns see-through (a camera close behind); 0 hides it. */
  setOpacity(a: number): void {
    const v = Math.max(0, Math.min(1, a));
    if (v === this.opacity) return;
    this.opacity = v;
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
