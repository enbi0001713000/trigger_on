import type { Scene } from '@babylonjs/core/scene.js';
import { tickLeak } from '../core/body';
import { checkEnd, type EndReason } from '../core/matchFlow';
import { createRng } from '../core/rng';
import { ScoreBook, type ScoreRow } from '../core/scoring';
import type { Intent, Order, TeamId } from '../core/types';
import { AI_SKILLS, type Difficulty } from '../data/difficulty';
import type { MatchRules } from '../data/rules';
import type { TeamDef } from '../data/teams';
import { Brain } from './ai/brain';
import type { AiSkill } from './ai/perception';
import { buildCityStatics, planCity, type CityPlan, type CityStatics } from './cityMap';
import { CombatSystem, type DamageEvent } from './combat';
import { Combatant } from './combatant';
import { GearInput } from './gearInput';
import { pickSpawnPoints } from './spawn';
import { FixedStepper } from './stepper';
import { SupportSystem } from './support';
import { createWorld, type World, type WorldDeps } from './world';

export interface MatchSetup {
  seed: number;
  teams: TeamDef[];
  /** null: every member is AI. */
  playerMemberId: string | null;
  /** true: the player's member is driven by AI too (autoplay). */
  playerAi: boolean;
  rules: MatchRules;
  /** Enemy squads' AI strength. The player's squad always uses 'normal'. */
  difficulty: Difficulty;
}

export interface MatchResult {
  reason: EndReason;
  table: ScoreRow[];
  survivalTeam: TeamId | null;
}

export type MatchEvent =
  | { type: 'damage'; e: DamageEvent }
  | { type: 'out'; victim: Combatant; cause: 'gauge' | 'vital' | 'self'; credited: TeamId | null; time: number }
  | { type: 'end'; result: MatchResult };

const THINK_EVERY_TICKS = Math.round(60 / AI_SKILLS.normal.thinkHz);
const SPAWN_MIN_DIST = 25;

export class MatchSim {
  readonly combat: CombatSystem;
  readonly support: SupportSystem;
  readonly score: ScoreBook;
  readonly stepper: FixedStepper;
  time = 0;
  result: MatchResult | null = null;

  private readonly brains = new Map<string, Brain>();
  private readonly gearInput: GearInput;
  private readonly listeners = new Set<(ev: MatchEvent) => void>();
  private readonly processedOuts = new Set<string>();
  private readonly playerC: Combatant | null;
  private playerIntent: Intent | null = null;
  private tickCount = 0;

  static async create(scene: Scene, deps: WorldDeps, setup: MatchSetup): Promise<MatchSim> {
    const plan = planCity(createRng(setup.seed));
    let statics: CityStatics | null = null;
    const world = await createWorld(scene, deps, (s) => (statics = buildCityStatics(s, plan)));
    return new MatchSim(world, plan, statics!, setup);
  }

  readonly combatants: Combatant[];

  private constructor(
    readonly world: World,
    readonly plan: CityPlan,
    /** The meshes to draw (see buildCityStatics). */
    readonly statics: CityStatics,
    readonly setup: MatchSetup,
  ) {
    const rules = setup.rules;
    const members = setup.teams.flatMap((t) => t.members);
    const spawns = pickSpawnPoints(world, createRng(setup.seed + 1), members.length, SPAWN_MIN_DIST);
    this.combatants = members.map((m, i) => {
      const c = new Combatant(world, m, spawns[i], rules);
      const yaw = Math.atan2(-spawns[i].x, -spawns[i].z); // face the map centre
      c.intent.yaw = yaw;
      c.yaw = yaw;
      return c;
    });
    this.playerC = this.combatants.find((c) => c.id === setup.playerMemberId) ?? null;

    this.score = new ScoreBook(setup.teams.map((t) => t.id), rules);
    this.support = new SupportSystem(rules);
    this.combat = new CombatSystem(world, rules, createRng(setup.seed + 2), {
      onDamage: (e) => {
        this.score.recordDamage(e.victim.id, e.victim.team, e.attacker.team, e.time);
        this.emit({ type: 'damage', e });
      },
      onShot: (e) => {
        for (const b of this.brains.values()) b.hear(e);
      },
      blockers: () => this.support.blockers(this.combatants, this.time),
    });
    this.gearInput = new GearInput(rules, this.combat, this.support);
    this.stepper = new FixedStepper(world, (dt) => this.tick(dt));

    const playerTeam = this.combatants.find((c) => c.id === setup.playerMemberId)?.team ?? null;
    this.combatants.forEach((c, i) => {
      if (c === this.playerC && !setup.playerAi) return;
      this.brains.set(
        c.id,
        new Brain(c, {
          world,
          all: () => this.combatants,
          leaderOf: (x) => this.leaderOf(x),
          rng: createRng(setup.seed * 1000 + i + 3),
          skill: c.team === playerTeam ? AI_SKILLS.normal : AI_SKILLS[setup.difficulty],
          playerId: setup.playerMemberId,
          attackersOn: (id, except) => this.attackersOn(id, except),
        }),
      );
    });
  }

  /** The AI table driving a member, or null for a member the player drives. */
  skillOf(memberId: string): AiSkill | null {
    return this.brains.get(memberId)?.skill ?? null;
  }

  player(): Combatant | null {
    return this.playerC;
  }

  /** The player's input for the coming ticks. Ignored once the player is out, and in autoplay. */
  setPlayerIntent(i: Intent): void {
    this.playerIntent = { ...i };
  }

  setOrder(memberId: string, order: Order): void {
    const c = this.combatants.find((x) => x.id === memberId);
    if (c && !c.isOut) c.order = order;
  }

  on(fn: (ev: MatchEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** One fixed step of the whole match. Does nothing once the match has ended. */
  tick(dt: number): void {
    if (this.result) return;
    const now = this.time;
    const all = this.combatants;

    // 1. AI
    const think = this.tickCount % THINK_EVERY_TICKS === 0;
    for (const b of this.brains.values()) {
      if (think) b.think(now);
      b.drive(now);
    }
    // 2. Player input
    const p = this.playerC;
    if (p && !p.isOut && this.playerIntent && !this.brains.has(p.id)) {
      Object.assign(p.intent, this.playerIntent);
      // Switch requests are one-shot: a frame that runs several ticks must not cycle several slots.
      this.playerIntent.switchRight = null;
      this.playerIntent.switchLeft = null;
    }
    // 3. Gear
    this.gearInput.process(all, now);
    // 4. Movement
    for (const c of all) c.step(dt);
    // 5. Attacks and support in flight
    this.combat.tick(dt, now, all);
    this.support.tick(now, all);
    // 6. Leak from lost limbs
    for (const c of all) if (!c.isOut) tickLeak(c.body, dt, this.setup.rules);

    this.time = now + dt;
    this.tickCount++;

    // 7. Outs
    for (const c of all) {
      if (!c.isOut || this.processedOuts.has(c.id)) continue;
      this.processedOuts.add(c.id);
      const cause = c.body.outCause ?? 'gauge';
      const credited = this.score.recordOut(c.id, c.team, cause, this.time);
      c.retire();
      this.emit({ type: 'out', victim: c, cause, credited, time: this.time });
    }
    // 8. End
    const alive = {} as Record<TeamId, number>;
    for (const t of this.setup.teams) alive[t.id] = 0;
    for (const c of all) if (!c.isOut) alive[c.team] += 1;
    const reason = checkEnd(this.time, this.setup.rules, alive);
    if (reason) {
      const left = this.setup.teams.map((t) => t.id).filter((id) => alive[id] > 0);
      const survivalTeam = this.score.awardSurvival(left);
      this.result = { reason, table: this.score.table(), survivalTeam };
      this.emit({ type: 'end', result: this.result });
    }
  }

  /** Frees the match's physics characters, navmesh and scene. The sim must not tick afterwards. */
  dispose(): void {
    for (const c of this.combatants) c.retire();
    this.listeners.clear();
    this.world.dispose();
  }

  /** AI teams follow their first living member; the player's team follows the player while the player is in. */
  private leaderOf(c: Combatant): Combatant | null {
    const p = this.playerC;
    if (p && p.team === c.team && !p.isOut) return p;
    return this.combatants.find((x) => x.team === c.team && !x.isOut) ?? null;
  }

  private attackersOn(targetId: string, except: Combatant): number {
    const target = this.combatants.find((c) => c.id === targetId);
    let n = 0;
    for (const c of this.combatants) {
      const b = this.brains.get(c.id);
      if (!b || c === except || c.isOut || c.team === target?.team) continue;
      if (b.mode === 'engage' && b.targetId === targetId) n++;
    }
    return n;
  }

  private emit(ev: MatchEvent): void {
    for (const fn of this.listeners) fn(ev);
  }
}

