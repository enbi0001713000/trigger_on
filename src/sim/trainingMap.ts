import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { CityStatics } from './cityMap';

const WALL_H = 6;

interface Box {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  y0?: number;
}

function box(scene: Scene, name: string, b: Box): Mesh {
  const m = MeshBuilder.CreateBox(name, { width: b.w, depth: b.d, height: b.h }, scene);
  m.position.set(b.x, (b.y0 ?? 0) + b.h / 2, b.z);
  return m;
}

/**
 * The training ground: an 80 m square floor (x, z in -40..40) and a range lane running east to x = 130
 * (z in -6..6), walled in. Inside: an 8 m tower, a low wall, and boxes 3/6/10/14 m tall for jump pads and wires.
 */
export function buildTrainingStatics(scene: Scene): CityStatics {
  const ground = box(scene, 'ground', { x: 45, z: 0, w: 172, d: 82, h: 1, y0: -1 });
  ground.metadata = { kind: 'ground' };

  const wallBoxes: Box[] = [
    { x: 0, z: 40.5, w: 82, d: 1, h: WALL_H }, // north
    { x: 0, z: -40.5, w: 82, d: 1, h: WALL_H }, // south
    { x: -40.5, z: 0, w: 1, d: 82, h: WALL_H }, // west
    { x: 40.5, z: 23.25, w: 1, d: 34.5, h: WALL_H }, // east, north of the lane
    { x: 40.5, z: -23.25, w: 1, d: 34.5, h: WALL_H }, // east, south of the lane
    { x: 85.5, z: 6.5, w: 90, d: 1, h: WALL_H }, // lane, north side
    { x: 85.5, z: -6.5, w: 90, d: 1, h: WALL_H }, // lane, south side
    { x: 130.5, z: 0, w: 1, d: 14, h: WALL_H }, // lane end
  ];
  const walls = wallBoxes.map((b, i) => {
    const m = box(scene, `wall-${i}`, b);
    m.metadata = { kind: 'wall' };
    return m;
  });

  const blocks: (Box & { color: number })[] = [
    { x: 10, z: -25, w: 4, d: 4, h: 8, color: 0 }, // the tower a dummy stands on
    { x: -30, z: 32, w: 4, d: 4, h: 3, color: 1 },
    { x: -20, z: 32, w: 4, d: 4, h: 6, color: 2 },
    { x: -10, z: 32, w: 4, d: 4, h: 10, color: 3 },
    { x: 0, z: 32, w: 4, d: 4, h: 14, color: 4 },
    { x: 30, z: 32, w: 4, d: 4, h: 14, color: 4 },
  ];
  const covers: Box[] = [
    { x: 17, z: -10, w: 1, d: 8, h: 4 }, // low wall with a dummy behind it, for arc shots
    { x: -25, z: 15, w: 6, d: 1, h: 1.4 }, // waist-high cover
  ];

  const colliders: Mesh[] = [];
  const visuals: Mesh[] = [ground, ...walls];
  blocks.forEach((b, i) => {
    const col = box(scene, `block-${i}-col`, b);
    col.isVisible = false;
    col.isPickable = false;
    colliders.push(col);
    const vis = box(scene, `block-${i}`, b);
    vis.metadata = { kind: 'building', colorIndex: b.color };
    visuals.push(vis);
  });
  const coverVisuals: Mesh[] = [];
  covers.forEach((c, i) => {
    const col = box(scene, `cover-${i}-col`, c);
    col.isVisible = false;
    col.isPickable = false;
    colliders.push(col);
    coverVisuals.push(box(scene, `cover-${i}`, c));
  });
  const coverMesh = Mesh.MergeMeshes(coverVisuals, true, true);
  if (coverMesh) {
    coverMesh.name = 'covers';
    coverMesh.metadata = { kind: 'cover' };
    visuals.push(coverMesh);
  }
  return { meshes: [ground, ...walls, ...colliders], halfSize: 130, visuals };
}
