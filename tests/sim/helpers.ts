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
import { emptyIntent, forward, right, type Hand, type Intent, type Vec3 } from '../../src/core/types';
import { CombatSystem, type ShotEvent } from '../../src/sim/combat';
import { SupportSystem } from '../../src/sim/support';
import { GearInput } from '../../src/sim/gearInput';
import { Brain } from '../../src/sim/ai/brain';
import type { AiSkill } from '../../src/sim/ai/perception';
import { AI_SKILLS, type Difficulty } from '../../src/data/difficulty';
import { pickSpawnPoints } from '../../src/sim/spawn';
import { MatchSim } from '../../src/sim/match';
import type { Loadout } from '../../src/core/loadout';
import { DEFAULT_BLUE, M1_TEAMS } from '../../src/data/teams';
import { trainingTeams } from '../../src/data/training';
import type { MatchRules } from '../../src/data/rules';
import type { TeamId } from '../../src/core/types';
import type { GearId } from '../../src/data/gears';
import { WireSystem } from '../../src/sim/wires';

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

/**
 * One AI (blue-1, at the origin facing +z) against a passive enemy (red-1) on flat ground, optionally with a
 * wall across x in -10..10 at z = wallAtZ (6 m tall, 0.5 m thick).
 */
export async function aiVsDummy(opts: {
  loadout: Loadout;
  enemyAt: Vec3;
  wallAtZ?: number;
  skill?: AiSkill;
  enemyLoadout?: Loadout;
}) {
  const scene = newScene();
  const deps = await loadNodeDeps();
  const world = await createWorld(scene, deps, (s) => {
    const ground = MeshBuilder.CreateBox('ground', { width: 200, depth: 200, height: 1 }, s);
    ground.position.y = -0.5;
    const meshes = [ground];
    if (opts.wallAtZ !== undefined) {
      const wall = MeshBuilder.CreateBox('wall', { width: 20, depth: 0.5, height: 6 }, s);
      wall.position.set(0, 3, opts.wallAtZ);
      meshes.push(wall);
    }
    return { meshes, halfSize: 100 };
  });
  const me = new Combatant(world, { ...TEST_MEMBER, loadout: opts.loadout }, { x: 0, y: 0, z: 0 }, DEFAULT_RULES);
  const enemy = new Combatant(
    world,
    { ...TEST_MEMBER, id: 'red-1', name: '赤-1', team: 'red', loadout: opts.enemyLoadout ?? { right: [null, null, null, null], left: [null, null, null, null] } },
    opts.enemyAt,
    DEFAULT_RULES,
  );
  me.intent.yaw = 0;
  enemy.intent.yaw = Math.PI;
  const all = [me, enemy];
  let loop: ReturnType<typeof aiLoop> | null = null;
  const brain = brainFor(world, me, all, () => null, 5, opts.skill ?? AI_SKILLS.hard, undefined, (x) =>
    loop ? loop.support.shieldActive(x, loop.now()) : false,
  );
  loop = aiLoop(world, all, [brain]);
  return { world, me, enemy, brain, run: loop.run, combat: loop.combat, support: loop.support };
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
  /** Puts A's crosshair on `point` as the open-ground shoulder camera would: yaw, pitch and viewOffset. */
  crosshairAt(point: Vec3): void;
  faceEachOther(): void;
  /** A presses `hand` for exactly one tick. */
  press(hand: Hand): void;
  run(seconds: number): void;
  /** Sim time of the next tick. */
  now(): number;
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

  const oneTick: Hand[] = [];
  const trackers: (() => void)[] = [];
  const gearInput = new GearInput(rules, combat, support);
  const stepper = new FixedStepper(world, (dt) => {
    for (const c of all) c.step(dt);
    // Support input goes first for everyone, so a shield raised this tick already blocks this tick's shots.
    gearInput.process(all, now);
    support.tick(now, all, dt);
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
    crosshairAt(point) {
      const f = A.feet;
      let { yaw, pitch } = yawPitchTo(A.eye, point);
      let cam = A.eye;
      for (let i = 0; i < 6; i++) {
        const d = forward(yaw, pitch);
        const r = right(yaw);
        cam = { x: f.x + r.x * 0.6 - d.x * 3.2, y: f.y + 1.9 - d.y * 3.2, z: f.z + r.z * 0.6 - d.z * 3.2 };
        ({ yaw, pitch } = yawPitchTo(cam, point));
      }
      const eye = A.eye;
      A.intent.yaw = yaw;
      A.intent.pitch = pitch;
      A.intent.viewOffset = { x: cam.x - eye.x, y: cam.y - eye.y, z: cam.z - eye.z };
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
    now: () => now,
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

export const dist2D = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Brains think at 10Hz and drive every tick; gear input, movement and combat follow, as in the match loop. */
function aiLoop(world: World, all: Combatant[], brains: Brain[]) {
  const rules = DEFAULT_RULES;
  let now = 0;
  let tickN = 0;
  const support = new SupportSystem(rules);
  const combat = new CombatSystem(world, rules, createRng(7), {
    onDamage: () => {},
    onShot: (e) => brains.forEach((b) => b.hear(e)),
    blockers: () => support.blockers(all, now),
  });
  const gear = new GearInput(rules, combat, support);
  const stepper = new FixedStepper(world, (dt) => {
    if (tickN % 6 === 0) brains.forEach((b) => b.think(now));
    brains.forEach((b) => b.drive(now));
    gear.process(all, now);
    all.forEach((c) => c.step(dt));
    combat.tick(dt, now, all);
    support.tick(now, all, dt);
    now += dt;
    tickN++;
  });
  return { run: (seconds: number) => void stepper.advanceSim(seconds), combat, support, now: () => now };
}

function brainFor(
  world: World,
  c: Combatant,
  all: Combatant[],
  leaderOf: (c: Combatant) => Combatant | null,
  seed: number,
  skill: AiSkill = AI_SKILLS.hard,
  player: { id: string | null; attackersOn: (id: string, except: Combatant) => number } = { id: null, attackersOn: () => 0 },
  shieldUp?: (c: Combatant) => boolean,
): Brain {
  return new Brain(c, {
    world,
    all: () => all,
    leaderOf,
    rng: createRng(seed),
    skill,
    playerId: player.id,
    attackersOn: player.attackersOn,
    shieldUp,
  });
}

/**
 * A motionless, near-unkillable player (blue-1) at the centre of the flat world, and `count` AIs of other
 * teams (red-1, green-1, yellow-1) side by side 6 m apart, 15 m away, facing it. Side by side, the AIs are
 * outside each other's view, so the player is the only enemy they can see. Each holds its spot (a move order to
 * where it stands) instead of patrolling away. The AIs know blue-1 is the player.
 */
export async function crowdAroundPlayer(skill: AiSkill, count = 3) {
  const world = await makeFlatWorld();
  const player = new Combatant(world, { ...TEST_MEMBER, id: 'blue-1', name: '青-1', maxGauge: 1e6 }, { x: 0, y: 0, z: 0 }, DEFAULT_RULES);
  const teams = ['red', 'green', 'yellow'] as const;
  const enemies = teams.slice(0, count).map((team, i) => {
    const feet = { x: (i - 1) * 6, y: 0, z: 15 };
    const c = new Combatant(world, { ...TEST_MEMBER, id: `${team}-1`, name: `${team}-1`, team }, feet, DEFAULT_RULES);
    c.intent.yaw = c.yaw = Math.atan2(-feet.x, -feet.z);
    c.order = { kind: 'move', point: feet }; // hold here, facing the player, rather than patrolling away
    return c;
  });
  const all = [player, ...enemies];
  const byId = new Map(all.map((c) => [c.id, c] as const));
  const brains: Brain[] = [];
  const attackersOn = (id: string, except: Combatant) => {
    const target = byId.get(id);
    return enemies.filter(
      (c, k) => c !== except && !c.isOut && c.team !== target?.team && brains[k].mode === 'engage' && brains[k].targetId === id,
    ).length;
  };
  enemies.forEach((c, k) => brains.push(brainFor(world, c, all, () => null, 50 + k, skill, { id: 'blue-1', attackersOn })));
  let now = 0;
  const loop = aiLoop(world, all, brains);
  return {
    player,
    enemies,
    brains,
    run: (seconds: number) => {
      loop.run(seconds);
      now += seconds;
    },
    time: () => now,
  };
}

/** A blue AI team of 3 in the seeded city. members[0] leads; `member` is members[1]. */
export async function cityTeam(seed: number, opts: { scatter?: number } = {}) {
  const world = await makeCityWorld(seed);
  const plan = planCity(createRng(seed));
  const [start] = pickSpawnPoints(world, createRng(seed), 1, 0);
  const scatter = opts.scatter ?? 3;
  const feetFor = (i: number): Vec3 => {
    if (i === 0) return start;
    for (let k = 0; k < 200; k++) {
      const r = world.nav.getRandomPointAround(start, scatter);
      if (r.y < 1 && dist2D(r, start) <= scatter) return { x: r.x, y: r.y, z: r.z };
    }
    return start;
  };
  const members = [0, 1, 2].map(
    (i) => new Combatant(world, { ...TEST_MEMBER, id: `blue-${i + 1}`, name: `青-${i + 1}` }, feetFor(i), DEFAULT_RULES),
  );
  const leader = members[0];
  const leaderOf = (_c: Combatant) => (leader.isOut ? null : leader);
  const brains = members.map((m, i) => brainFor(world, m, members, leaderOf, seed * 10 + i));
  const loop = aiLoop(world, members, brains);
  const member = members[1];
  return {
    world,
    member,
    members,
    leader,
    run: loop.run,
    /** A ground point between dist and dist+15 m (2D) from `member`, reachable from it. */
    walkablePointAtLeast(dist: number): Vec3 {
      world.nav.setRandomSeed(seed + 1000);
      for (let k = 0; k < 2000; k++) {
        const r = world.nav.getRandomPointAround(member.feet, dist + 15);
        const d = dist2D(r, member.feet);
        if (r.y < 1 && d >= dist && d <= dist + 15) return { x: r.x, y: r.y, z: r.z };
      }
      throw new Error('walkablePointAtLeast: none found');
    },
    /** The middle of the first low (≤6m) building's roof. */
    roofTopOfLowBuilding(): Vec3 {
      const b = plan.buildings.find((x) => x.h <= 6);
      if (!b) throw new Error('no low building');
      return { x: b.x, y: b.h + 0.05, z: b.z };
    },
  };
}

/** An AI (blue) and a motionless enemy (red) `dist` apart along a street with a clear line of sight. */
export async function cityDuelAI(seed: number, dist: number, skill: AiSkill = AI_SKILLS.hard, loadout?: Loadout) {
  const world = await makeCityWorld(seed);
  const onMesh = (p: Vec3) => dist2D(world.closestWalkable(p), p) < 0.3;
  let pair: [Vec3, Vec3] | null = null;
  for (const x of [20, -20, 60, -60]) {
    for (let z0 = -88; z0 + dist <= 88 && !pair; z0 += 2) {
      const a = { x, y: 0, z: z0 };
      const b = { x, y: 0, z: z0 + dist };
      if (!onMesh(a) || !onMesh(b)) continue;
      const clear =
        !world.raycast({ x, y: 1.6, z: z0 }, { x, y: 1.3, z: z0 + dist }).hit &&
        !world.raycast({ x, y: 1.0, z: z0 }, { x, y: 1.0, z: z0 + dist }).hit;
      if (clear) pair = [a, b];
    }
    if (pair) break;
  }
  if (!pair) throw new Error('cityDuelAI: no clear street segment');
  const me = new Combatant(world, { ...TEST_MEMBER, id: 'blue-1', name: '青-1', loadout: loadout ?? TEST_MEMBER.loadout }, pair[0], DEFAULT_RULES);
  const enemy = new Combatant(world, { ...TEST_MEMBER, id: 'red-1', name: '赤-1', team: 'red' }, pair[1], DEFAULT_RULES);
  me.intent.yaw = 0;
  enemy.intent.yaw = Math.PI;
  const all = [me, enemy];
  const brain = brainFor(world, me, all, () => null, seed, skill);
  const loop = aiLoop(world, all, [brain]);
  return { world, me, enemy, brain, run: loop.run };
}

export async function makeMatch(opts: { seed: number; player?: string; rules?: MatchRules; difficulty?: Difficulty }): Promise<MatchSim> {
  const deps = await loadNodeDeps();
  return MatchSim.create(newScene(), deps, {
    seed: opts.seed,
    teams: M1_TEAMS,
    playerMemberId: opts.player ?? null,
    playerAi: false,
    rules: opts.rules ?? DEFAULT_RULES,
    difficulty: opts.difficulty ?? 'hard',
  });
}

/** The training ground with blue-1 as the player (DEFAULT_BLUE[0] unless a loadout is given). */
export async function makeTraining(loadout?: Loadout, rules: MatchRules = DEFAULT_RULES): Promise<MatchSim> {
  const deps = await loadNodeDeps();
  return MatchSim.create(newScene(), deps, {
    seed: 1,
    teams: trainingTeams(loadout ?? DEFAULT_BLUE[0]),
    playerMemberId: 'blue-1',
    playerAi: false,
    rules,
    difficulty: 'easy',
    mode: 'training',
  });
}

/** Runs the match for `sec` seconds at 60 Hz. */
export function stepFor(m: MatchSim, sec: number): void {
  const n = Math.round(sec * 60);
  for (let i = 0; i < n; i++) m.tick(1 / 60);
}

/** A lethal head hit from someone on `byTeam`. The out itself is processed on the next tick. */
export function knockOut(m: MatchSim, victim: Combatant, byTeam: TeamId): void {
  const attacker = m.combatants.find((c) => c.team === byTeam)!;
  m.combat.applyHitTo(victim, attacker, { part: 'head', vitalCore: false, damage: 1, lethal: true, attackerId: attacker.id, attackerTeam: byTeam }, m.time);
}

export function knockOutTeams(m: MatchSim, teams: TeamId[], byTeam: TeamId): void {
  for (const c of m.combatants) if (teams.includes(c.team)) knockOut(m, c, byTeam);
}

/** Tower faces 26 m apart (x = ±13), 8 m up: a wire between them runs along x at y = 8. */
export const TOWER_FACES = { west: { x: -13, y: 8, z: 0 }, east: { x: 13, y: 8, z: 0 } };
/** Pillar faces either side of a 10 m wall across x = 0 at z = 40. */
export const WALLED_FACES = { west: { x: -11, y: 6, z: 40 }, east: { x: 11, y: 6, z: 40 } };

/**
 * A flat floor with two 10 m towers (4 m square, centres x = ±15, z = 0), and at z = 40 two pillars (x = ±12)
 * with a wall between them. A (blue-1) holds a wire in its left hand; `more` adds combatants (red-1, red-2, ...).
 * The loop runs like the match: gear, grabs, movement, attacks, support, wires, then outs.
 */
export async function wireWorld(opts: { at?: Vec3; more?: Vec3[]; extra?: { w: number; h: number; d: number; x: number; z: number }[] } = {}) {
  const scene = newScene();
  const deps = await loadNodeDeps();
  const world = await createWorld(scene, deps, (s) => {
    const box = (name: string, w: number, h: number, d: number, x: number, z: number) => {
      const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, s);
      m.position.set(x, h / 2, z);
      return m;
    };
    const ground = MeshBuilder.CreateBox('ground', { width: 200, depth: 200, height: 1 }, s);
    ground.position.y = -0.5;
    return {
      meshes: [
        ground,
        box('towerW', 4, 10, 4, -15, 0),
        box('towerE', 4, 10, 4, 15, 0),
        box('pillarW', 2, 10, 2, -12, 40),
        box('pillarE', 2, 10, 2, 12, 40),
        box('wall', 1, 10, 4, 0, 40),
        ...(opts.extra ?? []).map((b, i) => box(`extra${i}`, b.w, b.h, b.d, b.x, b.z)),
      ],
      halfSize: 100,
    };
  });
  const rules = DEFAULT_RULES;
  const member = (id: string, team: TeamId, left: (GearId | null)[] = []): MemberDef => ({
    id,
    name: id,
    team,
    maxGauge: 100,
    loadout: { right: [null, null, null, null], left: [...left, null, null, null, null].slice(0, 4) },
  });
  const A = new Combatant(world, member('blue-1', 'blue', ['wire']), opts.at ?? { x: 0, y: 0, z: -10 }, rules);
  const others = (opts.more ?? []).map((at, i) => new Combatant(world, member(`red-${i + 1}`, 'red'), at, rules));
  const all: Combatant[] = [A, ...others];
  let now = 0;
  const support = new SupportSystem(rules);
  const combat = new CombatSystem(world, rules, createRng(1), {
    onDamage: () => {},
    onShot: () => {},
    blockers: () => support.blockers(all, now),
  });
  const wires = new WireSystem(world);
  const gearInput = new GearInput(rules, combat, support, wires);
  const oneTick: Hand[] = [];
  const processed = new Set<string>();
  const stepper = new FixedStepper(world, (dt) => {
    gearInput.process(all, now);
    for (const c of all) {
      if (c.intent.grab && !c.isOut) wires.grab(c);
      c.intent.grab = false;
    }
    for (const c of all) c.step(dt);
    combat.tick(dt, now, all);
    support.tick(now, all, dt);
    wires.tick(dt, now, all);
    for (const hand of oneTick.splice(0)) {
      if (hand === 'right') A.intent.useRight = false;
      else A.intent.useLeft = false;
    }
    now += dt;
    for (const c of all) {
      if (!c.isOut || processed.has(c.id)) continue;
      processed.add(c.id);
      wires.removeOwnedBy(c.id);
      c.retire();
    }
  });
  return {
    world,
    A,
    others,
    all,
    wires,
    now: () => now,
    run: (seconds: number) => void stepper.advanceSim(seconds),
    /** Points A's intent at a world point from its eye. */
    aimAt(p: Vec3) {
      const e = A.eye;
      A.intent.yaw = Math.atan2(p.x - e.x, p.z - e.z);
      A.intent.pitch = Math.atan2(p.y - e.y, Math.hypot(p.x - e.x, p.z - e.z));
    },
    press(hand: Hand) {
      if (hand === 'right') A.intent.useRight = true;
      else A.intent.useLeft = true;
      oneTick.push(hand);
    },
  };
}
