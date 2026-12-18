import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import { createWorld, type World } from '../../src/sim/world';
import { loadNodeDeps } from '../../src/sim/deps.node';
import { buildCityStatics, planCity } from '../../src/sim/cityMap';
import { createRng } from '../../src/core/rng';

export const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

export function newScene(): Scene {
  const engine = new NullEngine();
  return new Scene(engine);
}

/** 100m square floor plus a 10x8x10 box at (10,4,0). */
export async function makeTestWorld(): Promise<World> {
  const scene = newScene();
  const deps = await loadNodeDeps();
  return createWorld(scene, deps, (s) => {
    const ground = MeshBuilder.CreateBox('ground', { width: 100, depth: 100, height: 1 }, s);
    ground.position.y = -0.5;
    const box = MeshBuilder.CreateBox('box', { width: 10, depth: 10, height: 8 }, s);
    box.position.set(10, 4, 0);
    return { meshes: [ground, box], halfSize: 50 };
  });
}

/** The seeded M1 city, built headless. */
export async function makeCityWorld(seed: number): Promise<World> {
  const scene = newScene();
  const deps = await loadNodeDeps();
  return createWorld(scene, deps, (s) => buildCityStatics(s, planCity(createRng(seed))));
}
