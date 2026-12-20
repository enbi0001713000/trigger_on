import type { Scene } from '@babylonjs/core/scene.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { HavokPlugin } from '@babylonjs/core/Physics/v2/Plugins/havokPlugin.js';
import { PhysicsAggregate } from '@babylonjs/core/Physics/v2/physicsAggregate.js';
import { PhysicsShapeType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin.js';
import { PhysicsRaycastResult } from '@babylonjs/core/Physics/physicsRaycastResult.js';
import type { PhysicsEngine } from '@babylonjs/core/Physics/v2/physicsEngine.js';
import '@babylonjs/core/Physics/joinedPhysicsEngineComponent.js';
import { CreateNavigationPluginAsync, type RecastNavigationJSPluginV2 } from '@babylonjs/addons/navigation/index.js';
import type { Vec3 } from '../core/types';

export const GRAVITY_Y = -20;

/** Collision layers: world raycasts see only static geometry; characters collide with statics, not each other. */
export const LAYER_STATIC = 1;
export const LAYER_CHARACTER = 2;
/** Wires: characters stand on them; shots and sight (world raycasts) pass through. */
export const LAYER_WIRE = 4;
const STATIC_ONLY = { membership: LAYER_STATIC, collideWith: LAYER_STATIC };

export interface WorldDeps {
  havok: unknown;
  recast: unknown;
}

export interface RaycastHit {
  hit: boolean;
  fraction: number;
  point: Vec3;
}

export interface World {
  scene: Scene;
  nav: RecastNavigationJSPluginV2;
  physics: PhysicsEngine;
  halfSize: number;
  raycast(from: Vec3, to: Vec3): RaycastHit;
  closestWalkable(p: Vec3): Vec3;
  dispose(): void;
}

// maxObstacles: 0 keeps a solo navmesh. Left undefined, the plugin silently builds a tile cache,
// which truncates a 200m map partway across.
const NAV_PARAMS = {
  maxObstacles: 0,
  cs: 0.4,
  ch: 0.2,
  walkableSlopeAngle: 35,
  walkableHeight: 10,
  walkableClimb: 3,
  walkableRadius: 2,
  maxEdgeLen: 12,
  maxSimplificationError: 1.3,
  minRegionArea: 8,
  mergeRegionArea: 20,
  maxVertsPerPoly: 6,
  detailSampleDist: 6,
  detailSampleMaxError: 1,
};

const CLOSEST_SEARCH = [
  { x: 1, y: 1, z: 1 },
  { x: 4, y: 4, z: 4 },
  { x: 16, y: 60, z: 16 },
  { x: 64, y: 200, z: 64 },
];

const toV = (p: Vec3) => new Vector3(p.x, p.y, p.z);

export async function createWorld(
  scene: Scene,
  deps: WorldDeps,
  buildStatics: (scene: Scene) => { meshes: Mesh[]; halfSize: number },
): Promise<World> {
  scene.enablePhysics(new Vector3(0, GRAVITY_Y, 0), new HavokPlugin(false, deps.havok));
  // Physics only advances through FixedStepper.
  scene.physicsEnabled = false;
  const physics = scene.getPhysicsEngine() as PhysicsEngine;

  const { meshes, halfSize } = buildStatics(scene);
  for (const m of meshes) {
    m.computeWorldMatrix(true);
    const agg = new PhysicsAggregate(m, PhysicsShapeType.BOX, { mass: 0 }, scene);
    agg.shape.filterMembershipMask = LAYER_STATIC;
  }

  const nav = await CreateNavigationPluginAsync({ instance: deps.recast });
  // The plugin mutates the parameters it is given, so pass a copy.
  nav.createNavMesh(meshes, { ...NAV_PARAMS } as never);

  const result = new PhysicsRaycastResult();
  return {
    scene,
    nav,
    physics,
    halfSize,
    raycast(from, to) {
      physics.raycastToRef(toV(from), toV(to), result, STATIC_ONLY);
      if (!result.hasHit) return { hit: false, fraction: 1, point: { ...to } };
      const p = result.hitPointWorld;
      const total = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) || 1;
      const d = Math.hypot(p.x - from.x, p.y - from.y, p.z - from.z);
      return { hit: true, fraction: d / total, point: { x: p.x, y: p.y, z: p.z } };
    },
    closestWalkable(p) {
      // Widen the search box until a polygon is found; a failed query returns garbage, not the input.
      for (const halfExtents of CLOSEST_SEARCH) {
        const r = nav.navMeshQuery.findClosestPoint(p, { halfExtents });
        if (r.success && r.polyRef !== 0) return { x: r.point.x, y: r.point.y, z: r.point.z };
      }
      return { ...p };
    },
    dispose() {
      nav.dispose();
      scene.dispose();
    },
  };
}
