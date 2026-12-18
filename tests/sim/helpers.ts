import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import { createWorld, type World } from '../../src/sim/world';
import { loadNodeDeps } from '../../src/sim/deps.node';
import { buildCityStatics, planCity } from '../../src/sim/cityMap';
import { createRng } from '../../src/core/rng';
import { Combatant, type MemberDef } from '../../src/sim/combatant';
import { FixedStepper } from '../../src/sim/stepper';
import { DEFAULT_RULES } from '../../src/data/rules';
import { emptyIntent, type Hand, type Intent, type Vec3 } from '../../src/core/types';
import { CombatSystem, type ShotEvent } from '../../src/sim/combat';
import { SupportSystem } from '../../src/sim/support';
import { GEARS } from '../../src/data/gears';
import type { GearId } from '../../src/data/gears';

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

/** A 200m flat floor and nothing else. */
export async function makeFlatWorld(): Promise<World> {
  const scene = newScene();
  const deps = await loadNodeDeps();
  return createWorld(scene, deps, (s) => {
    const ground = MeshBuilder.CreateBox('ground', { width: 200, depth: 200, height: 1 }, s);
    ground.position.y = -0.5;
    return { meshes: [ground], halfSize: 100 };
  });
}

export const TEST_MEMBER: MemberDef = {
  id: 'blue-1',
  name: '青-1',
  team: 'blue',
  maxGauge: 100,
  loadout: { right: ['blade', 'straightShot', null, null], left: ['shield', 'jumpPad', null, null] },
};

/** One combatant on a flat floor, holding `intent` for `seconds`. maxY is the highest the feet reached. */
export async function moveFor(
  seconds: number,
  intent: Partial<Intent>,
  setup?: (c: Combatant) => void,
): Promise<{ c: Combatant; maxY: number }> {
  const world = await makeFlatWorld();
  const c = new Combatant(world, TEST_MEMBER, { x: 0, y: 0, z: 0 }, DEFAULT_RULES);
  setup?.(c);
  c.intent = { ...emptyIntent(), ...intent };
  let maxY = -Infinity;
  const stepper = new FixedStepper(world, (dt) => {
    c.step(dt);
    maxY = Math.max(maxY, c.feet.y);
  });
  stepper.advanceSim(seconds);
  return { c, maxY };
}

export interface Duel {
  world: World;
  A: Combatant;
  B: Combatant;
  ally?: Combatant;
  combat: CombatSystem;
  support: SupportSystem;
  shots: ShotEvent[];
  /** Points A's intent at `target`'s feet + height, from A's eye. */
  aimAt(target: Combatant, height: number): void;
  faceEachOther(): void;
  /** A presses `hand` for exactly one tick. */
  press(hand: Hand): void;
  run(seconds: number): void;
  addAlly(opts: { at: Vec3 }): Combatant;
  runTrackMaxY(c: Combatant, seconds: number): number;
}

const pad4 = (slots?: (GearId | null)[]): (GearId | null)[] => [...(slots ?? []), null, null, null, null].slice(0, 4);

/** A (blue, origin, facing +z) against B (red, (0,0,dist), facing −z) on a flat floor; both maxGauge 100. */
export async function duel(opts: {
  dist: number;
  A?: (GearId | null)[];
  ALeft?: (GearId | null)[];
  B?: (GearId | null)[];
  BLeft?: (GearId | null)[];
  wallAtZ?: number;
  allyBetween?: boolean;
}): Promise<Duel> {
  const scene = newScene();
  const deps = await loadNodeDeps();
  const world = await createWorld(scene, deps, (s) => {
    const ground = MeshBuilder.CreateBox('ground', { width: 300, depth: 300, height: 1 }, s);
    ground.position.y = -0.5;
    const meshes = [ground];
    if (opts.wallAtZ !== undefined) {
      const wall = MeshBuilder.CreateBox('wall', { width: 20, depth: 0.5, height: 6 }, s);
      wall.position.set(0, 3, opts.wallAtZ);
      meshes.push(wall);
    }
    return { meshes, halfSize: 150 };
  });
  const rules = DEFAULT_RULES;
  let allyCount = 1;
  const member = (id: string, team: 'blue' | 'red', right?: (GearId | null)[], left?: (GearId | null)[]): MemberDef => ({
    id,
    name: id,
    team,
    maxGauge: 100,
    loadout: { right: pad4(right), left: pad4(left) },
  });
  const A = new Combatant(world, member('blue-1', 'blue', opts.A, opts.ALeft), { x: 0, y: 0, z: 0 }, rules);
  const B = new Combatant(world, member('red-1', 'red', opts.B, opts.BLeft), { x: 0, y: 0, z: opts.dist }, rules);
  A.intent.yaw = 0;
  B.intent.yaw = Math.PI;
  const all: Combatant[] = [A, B];
  const addAlly = ({ at }: { at: Vec3 }): Combatant => {
    allyCount += 1;
    const c = new Combatant(world, member(`blue-${allyCount}`, 'blue'), at, rules);
    all.push(c);
    return c;
  };
  const ally = opts.allyBetween ? addAlly({ at: { x: 0, y: 0, z: opts.dist / 2 } }) : undefined;

  let now = 0;
  const shots: ShotEvent[] = [];
  const support = new SupportSystem(rules);
  const combat = new CombatSystem(world, rules, createRng(1), {
    onDamage: () => {},
    onShot: (e) => shots.push(e),
    blockers: () => support.blockers(all, now),
  });

  const prevHeld = new Map<string, boolean>();
  const oneTick: Hand[] = [];
  const trackers: (() => void)[] = [];
  const stepper = new FixedStepper(world, (dt) => {
    for (const c of all) c.step(dt);
    // Support input goes first for everyone, so a shield raised this tick already blocks this tick's shots.
    const uses: { c: Combatant; hand: Hand; pressed: boolean; held: boolean; isSupport: boolean }[] = [];
    for (const c of all) {
      for (const hand of ['right', 'left'] as const) {
        const held = hand === 'right' ? c.intent.useRight : c.intent.useLeft;
        const key = `${c.id}:${hand}`;
        const pressed = held && !prevHeld.get(key);
        prevHeld.set(key, held);
        const slot = c.hands[hand];
        const gear = slot.slots[slot.active];
        uses.push({ c, hand, pressed, held, isSupport: gear !== null && GEARS[gear].kind === 'support' });
      }
    }
    for (const u of uses) if (u.isSupport) support.handleUse(u.c, u.hand, u.pressed, u.held, now);
    for (const u of uses) if (!u.isSupport) combat.handleUse(u.c, u.hand, u.pressed, u.held, now, all);
    support.tick(now, all);
    combat.tick(dt, now, all);
    for (const hand of oneTick.splice(0)) {
      if (hand === 'right') A.intent.useRight = false;
      else A.intent.useLeft = false;
    }
    for (const t of trackers) t();
    now += dt;
  });

  const yawPitchTo = (from: Vec3, to: Vec3) => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    return { yaw: Math.atan2(dx, dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
  };

  return {
    world,
    A,
    B,
    ally,
    combat,
    support,
    shots,
    aimAt(target, height) {
      const f = target.feet;
      const { yaw, pitch } = yawPitchTo(A.eye, { x: f.x, y: f.y + height, z: f.z });
      A.intent.yaw = yaw;
      A.intent.pitch = pitch;
    },
    faceEachOther() {
      A.intent.yaw = yawPitchTo(A.feet, B.feet).yaw;
      B.intent.yaw = yawPitchTo(B.feet, A.feet).yaw;
      A.intent.pitch = 0;
      B.intent.pitch = 0;
    },
    press(hand) {
      if (hand === 'right') A.intent.useRight = true;
      else A.intent.useLeft = true;
      oneTick.push(hand);
    },
    run(seconds) {
      stepper.advanceSim(seconds);
    },
    addAlly,
    runTrackMaxY(c, seconds) {
      let maxY = -Infinity;
      const t = () => {
        maxY = Math.max(maxY, c.feet.y);
      };
      trackers.push(t);
      stepper.advanceSim(seconds);
      trackers.splice(trackers.indexOf(t), 1);
      return maxY;
    },
  };
}
