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
import { buildTrainingStatics } from './trainingMap';
import { TRAINING_DUMMIES, TRAINING_PLAYER, type DummyDef } from '../data/training';
import { CombatSystem, type DamageEvent } from './combat';
import { Combatant } from './combatant';
import { GearInput } from './gearInput';
import { WireSystem } from './wires';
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
  /** 'training': the training ground (no AI, no end, scripted dummies that come back). Default 'match'. */
  mode?: 'match' | 'training';
}

export interface MatchResult {
  reason: EndReason;
  table: ScoreRow[];
  survivalTeam: TeamId | null;
}

export type MatchEvent =
  | { type: 'damage'; e: DamageEvent }
  | { type: 'out'; victim: Combatant; cause: 'gauge' | 'vital' | 'self'; credited: TeamId | null; time: number }
  | { type: 'end'; result: MatchResult }
  /** Training: a dummy that went out is replaced by a fresh one at its spot. */
  | { type: 'respawn'; old: Combatant; fresh: Combatant; time: number };

const THINK_EVERY_TICKS = Math.round(60 / AI_SKILLS.normal.thinkHz);
const SPAWN_MIN_DIST = 25;
const TRAINING_RESPAWN_SEC = 3;
const TRAINING_REFILL_SEC = 5;

interface DummyState {
  def: DummyDef;
  /** Mover: +1 or -1 along its right vector. */
  dir: number;
  /** When an out dummy comes back; null while it is in. */
  respawnAt: number | null;
}

export class MatchSim {
  readonly combat: CombatSystem;
  readonly support: SupportSystem;
  readonly wires: WireSystem;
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
  /** Training only: one entry per dummy, keyed by combatant index. */
  private readonly dummies = new Map<number, DummyState>();
  private nextRefill = TRAINING_REFILL_SEC;

  static async create(scene: Scene, deps: WorldDeps, setup: MatchSetup): Promise<MatchSim> {
    const training = setup.mode === 'training';
    const plan = training ? null : planCity(createRng(setup.seed));
    let statics: CityStatics | null = null;
    const world = await createWorld(scene, deps, (s) => (statics = plan ? buildCityStatics(s, plan) : buildTrainingStatics(s)));
    return new MatchSim(world, plan, statics!, setup);
  }

  get training(): boolean {
    return this.setup.mode === 'training';
  }

  readonly combatants: Combatant[];

  private constructor(
    readonly world: World,
    /** null on the training ground. */
    readonly plan: CityPlan | null,
    /** The meshes to draw (see buildCityStatics). */
    readonly statics: CityStatics,
    readonly setup: MatchSetup,
  ) {
    const rules = setup.rules;
    const members = setup.teams.flatMap((t) => t.members);
    const training = setup.mode === 'training';
    // Training: the player first, then one member per dummy in TRAINING_DUMMIES order.
    const layout = training
      ? [TRAINING_PLAYER, ...TRAINING_DUMMIES]
      : pickSpawnPoints(world, createRng(setup.seed + 1), members.length, SPAWN_MIN_DIST).map((feet) => ({
          feet,
          yaw: Math.atan2(-feet.x, -feet.z), // face the map centre
        }));
    this.combatants = members.map((m, i) => {
      const c = new Combatant(world, m, layout[i].feet, rules);
      c.intent.yaw = layout[i].yaw;
      c.yaw = layout[i].yaw;
      return c;
    });
    if (training) TRAINING_DUMMIES.forEach((def, i) => this.dummies.set(i + 1, { def, dir: 1, respawnAt: null }));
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
    this.wires = new WireSystem(world);
    this.gearInput = new GearInput(rules, this.combat, this.support, this.wires);
    this.stepper = new FixedStepper(world, (dt) => this.tick(dt));

    const playerTeam = this.combatants.find((c) => c.id === setup.playerMemberId)?.team ?? null;
    this.combatants.forEach((c, i) => {
      if (training) return;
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
          shieldUp: (x) => this.support.shieldActive(x, this.time),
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
      this.playerIntent.grab = false;
    }
    if (this.training) this.scriptTraining(now);
    // 3. Gear
    this.gearInput.process(all, now);
    for (const c of all) {
      if (c.intent.grab && !c.isOut) this.wires.grab(c);
      c.intent.grab = false;
    }
    // 4. Movement
    for (const c of all) c.step(dt);
    // 5. Attacks and support in flight
    this.combat.tick(dt, now, all);
    this.support.tick(now, all, dt);
    this.wires.tick(dt, now, all);
    // 6. Leak from lost limbs
    for (const c of all) if (!c.isOut) tickLeak(c.body, dt, this.setup.rules);

    this.time = now + dt;
    this.tickCount++;

    // 7. Outs
    all.forEach((c, i) => {
      if (!c.isOut || this.processedOuts.has(c.id)) return;
      this.processedOuts.add(c.id);
      const cause = c.body.outCause ?? 'gauge';
      const credited = this.training ? null : this.score.recordOut(c.id, c.team, cause, this.time);
      this.wires.removeOwnedBy(c.id);
      c.retire();
      const dummy = this.dummies.get(i);
      if (dummy) dummy.respawnAt = this.time + TRAINING_RESPAWN_SEC;
      this.emit({ type: 'out', victim: c, cause, credited, time: this.time });
    });
    if (this.training) {
      this.respawnDummies();
      return;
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
    this.wires.dispose();
    this.listeners.clear();
    this.world.dispose();
  }

  /** Training: dummies hold shields or walk; the player's gauge is topped up every few seconds. */
  private scriptTraining(now: number): void {
    for (const [i, d] of this.dummies) {
      const c = this.combatants[i];
      if (c.isOut) continue;
      c.intent.yaw = d.def.yaw;
      c.intent.useLeft = d.def.kind === 'shield';
      if (d.def.kind === 'mover') {
        const half = (d.def.span ?? 0) / 2;
        const f = c.feet;
        // Offset along the dummy's right vector (the direction moveX walks).
        const off = (f.x - d.def.feet.x) * Math.cos(d.def.yaw) - (f.z - d.def.feet.z) * Math.sin(d.def.yaw);
        if (d.dir > 0 && off >= half) d.dir = -1;
        else if (d.dir < 0 && off <= -half) d.dir = 1;
        c.intent.moveX = d.dir * (d.def.speed ?? 0);
      }
    }
    const p = this.playerC;
    if (p && now + 1e-9 >= this.nextRefill) {
      this.nextRefill += TRAINING_REFILL_SEC;
      if (!p.isOut) p.body.gauge = p.body.maxGauge;
    }
  }

  private respawnDummies(): void {
    for (const [i, d] of this.dummies) {
      if (d.respawnAt === null || this.time + 1e-9 < d.respawnAt) continue;
      const old = this.combatants[i];
      const fresh = new Combatant(this.world, old.member, d.def.feet, this.setup.rules);
      fresh.intent.yaw = d.def.yaw;
      fresh.yaw = d.def.yaw;
      this.combatants[i] = fresh;
      this.processedOuts.delete(old.id);
      d.respawnAt = null;
      d.dir = 1;
      this.emit({ type: 'respawn', old, fresh, time: this.time });
    }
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

