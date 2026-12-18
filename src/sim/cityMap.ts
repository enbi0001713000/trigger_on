import type { Scene } from '@babylonjs/core/scene.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import type { Rng } from '../core/rng';

export interface Building {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  colorIndex: number;
}

export interface CityPlan {
  buildings: Building[];
  covers: Building[];
  halfSize: 100;
}

export const STREETS = [-60, -20, 20, 60];
export const STREET_HALF_WIDTH = 6;
export const BUILDING_COLORS = 5;
const ALLEY = 2;
/** A 4m path runs inside the boundary walls. */
const EDGE = 96;
const WALL_HEIGHT = 40;

/** Block spans along one axis, between the streets and the edge path. */
function blockSpans(): [number, number][] {
  const edges = [-EDGE, ...STREETS.flatMap((s) => [s - STREET_HALF_WIDTH, s + STREET_HALF_WIDTH]), EDGE];
  const spans: [number, number][] = [];
  for (let i = 0; i < edges.length; i += 2) spans.push([edges[i], edges[i + 1]]);
  return spans;
}

export function planCity(rng: Rng): CityPlan {
  const spans = blockSpans();
  const blocks: { x: [number, number]; z: [number, number] }[] = [];
  for (const x of spans) for (const z of spans) blocks.push({ x, z });

  const plazaIdx = new Set<number>();
  while (plazaIdx.size < 3) plazaIdx.add(rng.int(0, blocks.length - 1));
  const plazas = [...plazaIdx].sort((a, b) => a - b).map((i) => blocks[i]);

  const buildings: Building[] = [];
  blocks.forEach((blk, i) => {
    if (plazaIdx.has(i)) return;
    const lotW = (blk.x[1] - blk.x[0] - ALLEY) / 2;
    const lotD = (blk.z[1] - blk.z[0] - ALLEY) / 2;
    for (let lx = 0; lx < 2; lx++) {
      for (let lz = 0; lz < 2; lz++) {
        const x0 = blk.x[0] + lx * (lotW + ALLEY);
        const z0 = blk.z[0] + lz * (lotD + ALLEY);
        const w = lotW * rng.range(0.5, 0.9);
        const d = lotD * rng.range(0.5, 0.9);
        const x = x0 + w / 2 + rng.next() * (lotW - w);
        const z = z0 + d / 2 + rng.next() * (lotD - d);
        const h = rng.next() < 0.25 ? rng.range(4, 6) : rng.range(9, 24);
        buildings.push({ x, z, w, d, h, colorIndex: rng.int(0, BUILDING_COLORS - 1) });
      }
    }
  });

  const covers: Building[] = [];
  for (let i = 0; i < 30; i++) {
    const turned = rng.next() < 0.5;
    const w = turned ? 1 : 2;
    const d = turned ? 2 : 1;
    let x: number;
    let z: number;
    if (i < 10) {
      const p = plazas[i % plazas.length];
      x = rng.range(p.x[0] + 2, p.x[1] - 2);
      z = rng.range(p.z[0] + 2, p.z[1] - 2);
    } else {
      const along = rng.range(-EDGE + 2, EDGE - 2);
      const street = rng.pick(STREETS) + rng.range(-4, 4);
      if (rng.next() < 0.5) {
        x = street;
        z = along;
      } else {
        x = along;
        z = street;
      }
    }
    covers.push({ x, z, w, d, h: 1.2, colorIndex: 0 });
  }

  return { buildings, covers, halfSize: 100 };
}

export interface CityStatics {
  /** One collider per object: physics and the navmesh are built from these. */
  meshes: Mesh[];
  halfSize: number;
  /** What is drawn: the floor and walls, plus buildings merged per colour and covers merged into one. */
  visuals: Mesh[];
}

function box(scene: Scene, name: string, b: { x: number; z: number; w: number; d: number; h: number }, y0 = 0): Mesh {
  const m = MeshBuilder.CreateBox(name, { width: b.w, depth: b.d, height: b.h }, scene);
  m.position.set(b.x, y0 + b.h / 2, b.z);
  return m;
}

function colliderAndVisual(scene: Scene, name: string, b: Building): { collider: Mesh; visual: Mesh } {
  const collider = box(scene, `${name}-col`, b);
  collider.isVisible = false;
  collider.isPickable = false;
  return { collider, visual: box(scene, name, b) };
}

export function buildCityStatics(scene: Scene, plan: CityPlan): CityStatics {
  const half = plan.halfSize;
  const ground = box(scene, 'ground', { x: 0, z: 0, w: half * 2, d: half * 2, h: 1 }, -1);
  ground.metadata = { kind: 'ground' };
  const walls = [
    box(scene, 'wall-n', { x: 0, z: half + 0.5, w: half * 2 + 2, d: 1, h: WALL_HEIGHT }),
    box(scene, 'wall-s', { x: 0, z: -half - 0.5, w: half * 2 + 2, d: 1, h: WALL_HEIGHT }),
    box(scene, 'wall-e', { x: half + 0.5, z: 0, w: 1, d: half * 2 + 2, h: WALL_HEIGHT }),
    box(scene, 'wall-w', { x: -half - 0.5, z: 0, w: 1, d: half * 2 + 2, h: WALL_HEIGHT }),
  ];
  for (const w of walls) w.metadata = { kind: 'wall' };

  const colliders: Mesh[] = [];
  const visuals: Mesh[] = [ground, ...walls];

  const byColor = new Map<number, Mesh[]>();
  plan.buildings.forEach((b, i) => {
    const { collider, visual } = colliderAndVisual(scene, `bldg-${i}`, b);
    colliders.push(collider);
    const list = byColor.get(b.colorIndex) ?? [];
    list.push(visual);
    byColor.set(b.colorIndex, list);
  });
  for (const [colorIndex, list] of [...byColor].sort((a, b) => a[0] - b[0])) {
    const merged = Mesh.MergeMeshes(list, true, true);
    if (merged) {
      merged.name = `buildings-${colorIndex}`;
      merged.metadata = { kind: 'building', colorIndex };
      visuals.push(merged);
    }
  }

  const coverVisuals: Mesh[] = [];
  plan.covers.forEach((c, i) => {
    const { collider, visual } = colliderAndVisual(scene, `cover-${i}`, c);
    colliders.push(collider);
    coverVisuals.push(visual);
  });
  const coverMesh = Mesh.MergeMeshes(coverVisuals, true, true);
  if (coverMesh) {
    coverMesh.name = 'covers';
    coverMesh.metadata = { kind: 'cover' };
    visuals.push(coverMesh);
  }

  return { meshes: [ground, ...walls, ...colliders], halfSize: half, visuals };
}
