import { Scene } from '@babylonjs/core/scene.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { GlowLayer } from '@babylonjs/core/Layers/glowLayer.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { Mesh as MeshClass } from '@babylonjs/core/Meshes/mesh.js';
import { CellMaterial } from '@babylonjs/materials/cell/cellMaterial.js';
import '@babylonjs/core/Rendering/outlineRenderer.js';
import { STREETS, STREET_HALF_WIDTH } from '../sim/cityMap';
import { BUILDING_PALETTE, OUTLINE_RGB } from './palette';

const SKY = '#8fd3ff';
const FOG = '#cdeeff';
const KIND_COLORS: Record<string, string> = {
  ground: '#5f5c55',
  wall: '#e9e4da',
  cover: '#d9a86c',
  road: '#44474e',
  marking: '#6e6e6a',
};

export const OUTLINE = { width: 0.04, color: new Color3(...OUTLINE_RGB) };

/** A flat-shaded toon material: a few light bands, no specular. */
export function toonMaterial(scene: Scene, name: string, hex: string): CellMaterial {
  const m = new CellMaterial(name, scene);
  m.diffuseColor = Color3.FromHexString(hex);
  m.computeHighLevel = true;
  return m;
}

export function outline(mesh: Mesh, width = OUTLINE.width): void {
  mesh.renderOutline = true;
  mesh.outlineWidth = width;
  mesh.outlineColor = OUTLINE.color;
}

function colorFor(mesh: Mesh): string {
  const meta = (mesh.metadata ?? {}) as { kind?: string; colorIndex?: number };
  if (meta.kind === 'building') return BUILDING_PALETTE[(meta.colorIndex ?? 0) % BUILDING_PALETTE.length];
  return KIND_COLORS[meta.kind ?? 'wall'] ?? KIND_COLORS.wall;
}

/** Sky, fog, light, glow, and a toon material with an outline on every static mesh. */
export function applyToonStyle(scene: Scene, staticMeshes: Mesh[]): void {
  scene.clearColor = Color4.FromHexString(`${SKY}ff`);
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogStart = 60;
  scene.fogEnd = 180;
  scene.fogColor = Color3.FromHexString(FOG);
  scene.ambientColor = new Color3(0.25, 0.25, 0.3);

  const hemi = new HemisphericLight('hemi', new Vector3(0.2, 1, 0.1), scene);
  hemi.intensity = 0.9;
  hemi.groundColor = new Color3(0.55, 0.6, 0.72);
  const sun = new DirectionalLight('sun', new Vector3(-0.45, -1, -0.3), scene);
  sun.intensity = 1.6;

  const glow = new GlowLayer('glow', scene);
  glow.intensity = 0.6;

  const materials = new Map<string, CellMaterial>();
  for (const mesh of staticMeshes) {
    const hex = colorFor(mesh);
    let mat = materials.get(hex);
    if (!mat) {
      mat = toonMaterial(scene, `toon-${hex}`, hex);
      materials.set(hex, mat);
    }
    mesh.material = mat;
    const kind = (mesh.metadata as { kind?: string } | null)?.kind;
    // The floor gets no outline: its outline pass would cover the thin road boxes, and its edges sit behind the walls.
    if (kind !== 'ground' && kind !== 'road' && kind !== 'marking') outline(mesh);
    glow.addExcludedMesh(mesh);
    mesh.freezeWorldMatrix();
  }
}

/** Grey roads along the street grid with dashed centre lines; drawn only, no collision. */
export function addStreets(scene: Scene, halfSize: number): Mesh[] {
  const roads: Mesh[] = [];
  const marks: Mesh[] = [];
  const len = halfSize * 2;
  for (const s of STREETS) {
    const ns = CreateBox(`road-ns-${s}`, { width: STREET_HALF_WIDTH * 2, depth: len, height: 0.04 }, scene);
    ns.position.set(s, 0.02, 0);
    const ew = CreateBox(`road-ew-${s}`, { width: len, depth: STREET_HALF_WIDTH * 2, height: 0.04 }, scene);
    ew.position.set(0, 0.02, s);
    roads.push(ns, ew);
    for (let t = -halfSize + 2; t < halfSize - 2; t += 6) {
      if (STREETS.some((o) => Math.abs(o - t - 1.5) < STREET_HALF_WIDTH + 1)) continue; // keep crossings clear
      const a = CreateBox('mark', { width: 0.25, depth: 3, height: 0.02 }, scene);
      a.position.set(s, 0.06, t + 1.5);
      const b = CreateBox('mark', { width: 3, depth: 0.25, height: 0.02 }, scene);
      b.position.set(t + 1.5, 0.06, s);
      marks.push(a, b);
    }
  }
  const out: Mesh[] = [];
  const road = MeshClass.MergeMeshes(roads, true, true);
  if (road) {
    road.name = 'roads';
    road.metadata = { kind: 'road' };
    out.push(road);
  }
  const mark = MeshClass.MergeMeshes(marks, true, true);
  if (mark) {
    mark.name = 'road-marks';
    mark.metadata = { kind: 'marking' };
    out.push(mark);
  }
  for (const m of out) m.isPickable = false;
  return out;
}
