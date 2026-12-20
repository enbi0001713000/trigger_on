import { armUsable } from '../../core/body';
import { usableGear } from '../../core/loadout';
import type { Rng } from '../../core/rng';
import { forward, right, type Hand, type Vec3 } from '../../core/types';
import { GEARS, type GearId } from '../../data/gears';
import type { Combatant } from '../combatant';
import type { ShotEvent } from '../combat';
import type { World } from '../world';
import { chooseGear, chooseSplit, decide, type Mode } from './decide';
import { launchPitch } from '../../core/ballistics';
import { canSee, type AiSkill } from './perception';

export interface BrainContext {
  world: World;
  all: () => Combatant[];
  /** AI teams: member 0. The player's team: the player. */
  leaderOf: (c: Combatant) => Combatant | null;
  rng: Rng;
  skill: AiSkill;
  /** The human player's member id, or null. Enemies engaging it are capped by skill.maxOnPlayer. */
  playerId: string | null;
  /** Living AIs of other teams than the target's, engaging that target, other than `except`. */
  attackersOn: (targetId: string, except: Combatant) => number;
  /** Whether a combatant holds a raised shield (picks one big pellet against it). */
  shieldUp?: (c: Combatant) => boolean;
}

const DEG = Math.PI / 180;
const REGROUP_DIST = 6;
const FOLLOW_STOP = 4;
const REPATH_MOVE = 3;
const REPATH_SEC = 1;
const WAYPOINT_REACHED = 0.8;
const OFF_MESH = 1.5;
const DISCONNECTED = 2;
const STRAFE_SEC = 1.5;
const DASH_BEYOND = 30;
const SHIELD_RECENT_SEC = 1.5;
const SHIELD_GAUGE_RATIO = 0.6;
const BLADE_SWING_DIST = 2.5;
/** A cloaked enemy is spotted in twice the skill's spot time, and never quicker than this. */
const CLOAK_SPOT_MIN = 0.3;
/** Hunting AIs cloak at or above this gauge ratio. */
const CLOAK_GAUGE_RATIO = 0.5;
/** Heavy rifle: hold this long for a full charge, or this long for half. */
const HEAVY_FULL_HOLD = 1.1;
const HEAVY_HALF_HOLD = 0.6;
const STEADY_SEC = 0.5;
const STEADY_MOVE = 1;
const LOOKING_AWAY = (60 * Math.PI) / 180;
const BLAST_PROBES = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
/** Lob at an enemy seen this recently, this far away, for at most this long per sighting. */
const LOB_MEMORY_SEC = 10;
const LOB_MIN = 10;
const LOB_MAX = 60;
const LOB_SEC = 3;
/** Beyond this the high arc flies more than the arc shot's 70 m of path; use the low one. */
const LOB_HIGH_MAX = 36;
/** A lancer stops this far from its target and thrusts. */
const LANCE_STANDOFF = 3;
const PATROL_RADIUS = 60;
const RETREAT_DIST = 30;
const STUCK_SEC = 1;
const STUCK_MOVE = 0.5;
const AIM_SETTLE_SEC = 1.5;
const UNDER_FIRE_SEC = 3;
const SNIPER_SETTLE_SEC = 0.8;
/** Hit by the player this recently, an AI may engage it whatever the cap. */
const RETALIATE_SEC = 3;
/** Distance to keep from the target with each ranged gear [near, far]. */
const SPACING: Record<GearId, [number, number]> = {
  blade: [0, 0],
  lance: [0, 0],
  throwDagger: [8, 20],
  straightShot: [15, 35],
  homingShot: [25, 50],
  arcShot: [20, 50],
  blastShot: [15, 40],
  sniperRifle: [60, Infinity],
  fastSniper: [60, Infinity],
  heavySniper: [60, Infinity],
  shield: [25, 50],
  jumpPad: [25, 50],
  wire: [25, 50],
  cloak: [25, 50],
};
/** Beyond this, a shot is mostly wasted gauge. */
const FIRE_MAX: Record<GearId, number> = {
  blade: BLADE_SWING_DIST,
  lance: 3.9,
  throwDagger: 25,
  straightShot: 35,
  homingShot: 55,
  arcShot: 70,
  blastShot: 50,
  sniperRifle: Infinity,
  fastSniper: Infinity,
  heavySniper: Infinity,
  shield: 0,
  jumpPad: 0,
  wire: 0,
  cloak: 0,
};

const d2 = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
const d3 = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const yawTo = (from: Vec3, to: Vec3) => Math.atan2(to.x - from.x, to.z - from.z);

export class Brain {
  mode: Mode = 'patrol';
  targetId: string | null = null;

  private regrouped = false;
  private noise: { pos: Vec3; time: number } | null = null;
  private readonly lastSeen = new Map<string, Vec3>();
  private readonly firstSeen = new Map<string, number>();
  private visible = new Set<string>();
  /** When each enemy now in sight came into sight; it is spotted once in sight for skill.spotSec. */
  private readonly sightSince = new Map<string, number>();
  private aimErr = { yaw: 0, pitch: 0 };
  private trail: { t: number; pos: Vec3 }[] = [];
  private trailFor: string | null = null;
  private strafeDir = 1;
  private strafeAt = 0;
  private fireToggle = false;
  /** A press being held on purpose (dagger throw): released at `until`. */
  private holding: { hand: Hand; until: number } | null = null;
  /** Where the heavy rifle's target stood over the last STEADY_SEC seconds. */
  private steadyTrail: { t: number; pos: Vec3 }[] = [];
  private steadyFor: string | null = null;
  /** When each enemy was last in sight. */
  private readonly lastSeenAt = new Map<string, number>();
  /** The current lob: at whom, since when, and for which sighting (its lastSeenAt). */
  private lob: { id: string; since: number; seenAt: number } | null = null;
  /** Sightings already lobbed at for the full time, by enemy id. */
  private readonly lobbedFor = new Map<string, number>();
  private patrolPoint: Vec3 | null = null;
  private retreatPoint: Vec3 | null = null;

  private path: Vec3[] = [];
  private pathIdx = 0;
  private pathGoal: Vec3 | null = null;
  private pathAt = -Infinity;
  private stuckFrom: { pos: Vec3; t: number } | null = null;

  constructor(
    private readonly self: Combatant,
    private readonly ctx: BrainContext,
  ) {}

  /** The AI table this brain plays with. */
  get skill(): AiSkill {
    return this.ctx.skill;
  }

  /** This think's aim error, radians. */
  get aimError(): { yaw: number; pitch: number } {
    return { ...this.aimErr };
  }

  /** Whether the enemy is spotted: in sight for at least the skill's spot time. */
  spotted(id: string): boolean {
    return this.visible.has(id);
  }

  /** A shot was fired somewhere. Enemy shots within hearing range become the latest noise. */
  hear(e: ShotEvent): void {
    if (e.shooter.team === this.self.team || this.self.isOut) return;
    if (d3(e.from, this.self.feet) > this.ctx.skill.hearRange) return;
    this.noise = { pos: e.shooter.feet, time: e.time };
  }

  think(now: number): void {
    const me = this.self;
    if (me.isOut) return;
    const { world, skill, rng } = this.ctx;
    const all = this.ctx.all();
    const seen: { id: string; dist: number }[] = [];
    const nowVisible = new Set<string>();
    for (const e of all) {
      if (e.team === me.team || e.isOut || !canSee(world, me, e, skill)) {
        this.sightSince.delete(e.id);
        continue;
      }
      if (!this.sightSince.has(e.id)) this.sightSince.set(e.id, now);
      // A cloaked enemy takes twice as long to make out, and never under CLOAK_SPOT_MIN.
      const spotSec = e.cloaked ? Math.max(CLOAK_SPOT_MIN, 2 * skill.spotSec) : skill.spotSec;
      if (now - this.sightSince.get(e.id)! < spotSec) continue;
      nowVisible.add(e.id);
      seen.push({ id: e.id, dist: d3(me.feet, e.feet) });
      this.lastSeen.set(e.id, e.feet);
      this.lastSeenAt.set(e.id, now);
      if (!this.visible.has(e.id)) this.firstSeen.set(e.id, now);
    }
    this.visible = nowVisible;

    const leader = this.ctx.leaderOf(me);
    if (!leader || leader === me || d2(me.feet, leader.feet) <= REGROUP_DIST) this.regrouped = true;
    const teammatesAlive = all.filter((c) => c.team === me.team && c !== me && !c.isOut).length;
    const focusId = me.order.kind === 'focus' ? me.order.targetId : null;

    // Cap on enemies engaging the player: past it, leave the player out of the targets (unless it hit us lately).
    const pid = this.ctx.playerId;
    const capped =
      pid !== null &&
      nowVisible.has(pid) &&
      Number.isFinite(skill.maxOnPlayer) &&
      this.ctx.attackersOn(pid, me) >= skill.maxOnPlayer &&
      !(me.lastDamagedBy === pid && now - me.lastDamagedAt <= RETALIATE_SEC);
    const targets = capped ? seen.filter((e) => e.id !== pid) : seen;

    const prevMode = this.mode;
    const d = decide({
      gaugeRatio: me.body.gauge / me.body.maxGauge,
      visibleEnemies: targets,
      order: me.order,
      focusLastKnown: focusId ? (this.lastSeen.get(focusId) ?? null) : null,
      regrouped: this.regrouped,
      teammatesAlive,
      noise: this.noise ? { pos: this.noise.pos, age: now - this.noise.time } : null,
      underFire: now - me.lastDamagedAt <= UNDER_FIRE_SEC,
    });
    this.mode = d.mode;
    this.targetId = d.targetId;
    // Held back with nobody else to fight: stand and watch the player, ready to step in.
    if (capped && this.mode !== 'engage' && this.mode !== 'retreat') {
      this.mode = 'watch';
      this.targetId = pid;
    }
    this.considerLob(now, all);
    if (this.mode === 'retreat' && (prevMode !== 'retreat' || !this.retreatPoint)) this.retreatPoint = this.pickRetreat();
    if (this.mode !== 'retreat') this.retreatPoint = null;

    // Aim error stays within ±aimErrorDeg: triangular (centre-heavy), and it settles while tracking one target.
    const tracked = this.targetId ? now - (this.firstSeen.get(this.targetId) ?? now) : 0;
    const settle = Math.max(skill.aimSettleFloor, 1 - tracked / AIM_SETTLE_SEC);
    const err = skill.aimErrorDeg * DEG * settle;
    const tri = () => (rng.next() + rng.next() - 1) * err;
    this.aimErr = { yaw: tri(), pitch: tri() };
  }

  /** Writes this tick's intent for the combatant. */
  drive(now: number): void {
    const me = this.self;
    if (me.isOut) return;
    const it = me.intent;
    it.moveX = 0;
    it.moveZ = 0;
    it.jump = false;
    it.dash = false;
    it.useRight = false;
    it.useLeft = false;
    it.switchRight = null;
    it.switchLeft = null;

    switch (this.mode) {
      case 'engage':
        this.engage(now);
        break;
      case 'retreat':
        if (this.retreatPoint) this.moveTo(this.retreatPoint, 2, now, true, true);
        break;
      case 'regroup': {
        const leader = this.ctx.leaderOf(me);
        if (leader && leader !== me) this.moveTo(leader.feet, FOLLOW_STOP, now, true);
        break;
      }
      case 'holdPoint':
        if (me.order.kind === 'move') this.moveTo(me.order.point, 1.5, now, true);
        break;
      case 'seekTarget': {
        const last = this.targetId ? this.lastSeen.get(this.targetId) : undefined;
        if (last) this.moveTo(last, 2, now, true);
        else this.patrol(now);
        break;
      }
      case 'investigate':
        if (this.noise) this.moveTo(this.noise.pos, 3, now, true);
        break;
      case 'patrol':
        this.patrol(now);
        break;
      case 'lob':
        this.lobAt(now);
        break;
      case 'watch': {
        const target = this.targetId ? this.ctx.all().find((c) => c.id === this.targetId) : undefined;
        if (target && !target.isOut) {
          const chest = target.chest;
          it.yaw = yawTo(me.eye, chest);
          it.pitch = Math.atan2(chest.y - me.eye.y, d2(me.eye, chest));
        }
        break;
      }
    }
    if (this.mode === 'seekTarget' || this.mode === 'investigate') this.cloakUp(now);
  }

  private engage(now: number): void {
    const me = this.self;
    const target = this.targetId ? this.ctx.all().find((c) => c.id === this.targetId) : undefined;
    if (!target || target.isOut) return;
    const it = me.intent;
    const dist = d3(me.feet, target.feet);

    // Gear for the distance among what the gauge can pay for (a shot needs gauge > cost); switch to it if needed.
    // Out of energy for shots, fall back to the blade, which costs nothing, and close in.
    const slots = { right: me.hands.right.slots, left: me.hands.left.slots };
    const armOk = { right: armUsable(me.body, 'right'), left: armUsable(me.body, 'left') };
    const affordable = (g: GearId | null) => (g !== null && GEARS[g].cost < me.body.gauge ? g : null);
    const paid = { right: slots.right.map(affordable), left: slots.left.map(affordable) };
    let pick = chooseGear(paid, armOk, dist, this.blastWorthy(target) ? 'blastShot' : null);
    if (!pick || !this.worthFiring(slots[pick.hand][pick.slot]!, dist)) pick = this.bladeSlot(armOk) ?? pick;
    if (pick && me.hands[pick.hand].active !== pick.slot) {
      if (pick.hand === 'right') it.switchRight = pick.slot;
      else it.switchLeft = pick.slot;
    }
    const gear: GearId | null = pick ? slots[pick.hand][pick.slot] : null;
    it.split = chooseSplit(dist, this.ctx.shieldUp?.(target) ?? false);

    // Aim at where the chest was one reaction time ago, plus this think's error.
    const chest = this.delayedChest(target, now);
    const eye = me.eye;
    it.yaw = yawTo(eye, chest) + this.aimErr.yaw;
    it.pitch = Math.atan2(chest.y - eye.y, d2(eye, chest)) + this.aimErr.pitch;

    // Spacing by gear, plus a side step that flips every 1.5s.
    if (now - this.strafeAt >= STRAFE_SEC) {
      this.strafeAt = now;
      this.strafeDir = this.ctx.rng.next() < 0.5 ? -1 : 1;
    }
    const kind = gear ? GEARS[gear].kind : 'shooter';
    // A dagger beyond slashing reach is thrown, so it keeps a thrower's distance.
    const throwing = gear === 'throwDagger' && dist > GEARS.throwDagger.range;
    if (kind === 'melee' && !throwing) {
      this.moveTo(target.feet, gear === 'lance' ? LANCE_STANDOFF : 1.2, now, false);
    } else {
      const [near, far] = gear ? SPACING[gear] : [25, 50];
      if (dist > far) this.moveTo(target.feet, far - 5, now, false);
      else if (dist < near) this.steer({ x: me.feet.x - target.feet.x, y: 0, z: me.feet.z - target.feet.z }, false);
      it.moveX = this.strafeDir;
    }

    // Fire on alternate ticks (a press each time) once the reaction time has passed.
    const seenFor = now - (this.firstSeen.get(target.id) ?? now);
    const canFire =
      pick !== null &&
      gear !== null &&
      this.visible.has(target.id) &&
      seenFor >= this.ctx.skill.reactionSec &&
      usableGear(me.hands, pick.hand, me.body, now) === gear &&
      this.worthFiring(gear, dist) &&
      (kind !== 'sniper' || seenFor >= SNIPER_SETTLE_SEC);
    let down = false;
    if (canFire && pick && gear === 'heavySniper') {
      // Charge fully at a target that stands still or looks away; otherwise let go at half a charge.
      const steady = this.targetSteady(target, now);
      if (!this.holding || this.holding.hand !== pick.hand) {
        if (now >= me.hands[pick.hand].readyAt) this.holding = { hand: pick.hand, until: now + (steady ? HEAVY_FULL_HOLD : HEAVY_HALF_HOLD) };
      }
      down = this.holding !== null && now < this.holding.until;
      if (this.holding && !down) this.holding = null;
      this.fireToggle = false;
    } else if (canFire && pick && throwing) {
      // Hold just past the throw threshold, then let go (the release throws).
      if (!this.holding || this.holding.hand !== pick.hand) this.holding = { hand: pick.hand, until: now + GEARS.throwDagger.holdSec + 0.1 };
      down = now < this.holding.until;
      if (!down) this.holding = null;
      this.fireToggle = false;
    } else {
      this.holding = null;
      this.fireToggle = canFire ? !this.fireToggle : false;
      down = this.fireToggle;
    }
    if (canFire && pick) {
      if (pick.hand === 'right') it.useRight = down;
      else it.useLeft = down;
    }

    // Raise a shield in the free hand when recently hurt and below 60%.
    const hurt = now - me.lastDamagedAt <= SHIELD_RECENT_SEC && me.body.gauge / me.body.maxGauge < SHIELD_GAUGE_RATIO;
    const free: Hand | null = pick ? (pick.hand === 'right' ? 'left' : 'right') : null;
    if (hurt && free && armOk[free] && !(gear && GEARS[gear].twoHanded)) {
      const s = me.hands[free].slots.indexOf('shield');
      if (s >= 0) {
        if (me.hands[free].active !== s) {
          if (free === 'right') it.switchRight = s;
          else it.switchLeft = s;
        }
        if (free === 'right') it.useRight = true;
        else it.useLeft = true;
      }
    }
  }

  /**
   * With nobody in sight, lob arc shots at an enemy seen in the last LOB_MEMORY_SEC seconds, 10–60 m away, for up
   * to LOB_SEC per sighting. Never at an enemy in sight: those are engaged.
   */
  private considerLob(now: number, all: Combatant[]): void {
    if (this.mode !== 'patrol' && this.mode !== 'investigate' && this.mode !== 'seekTarget') {
      this.lob = null;
      return;
    }
    const me = this.self;
    if (!this.arcSlot() || GEARS.arcShot.cost >= me.body.gauge) {
      this.lob = null;
      return;
    }
    let best: { id: string; seenAt: number } | null = null;
    for (const [id, seenAt] of this.lastSeenAt) {
      if (now - seenAt > LOB_MEMORY_SEC || this.lobbedFor.get(id) === seenAt) continue;
      const e = all.find((c) => c.id === id);
      const at = this.lastSeen.get(id);
      if (!e || e.isOut || !at) continue;
      const d = d3(me.feet, at);
      if (d < LOB_MIN || d > LOB_MAX) continue;
      if (!best || seenAt > best.seenAt) best = { id, seenAt };
    }
    if (!best) {
      this.lob = null;
      return;
    }
    if (!this.lob || this.lob.id !== best.id || this.lob.seenAt !== best.seenAt) this.lob = { ...best, since: now };
    if (now - this.lob.since >= LOB_SEC) {
      this.lobbedFor.set(best.id, best.seenAt);
      this.lob = null;
      return;
    }
    this.mode = 'lob';
    this.targetId = best.id;
  }

  private arcSlot(): { hand: Hand; slot: number } | null {
    for (const hand of ['right', 'left'] as const) {
      const slot = this.self.hands[hand].slots.indexOf('arcShot');
      if (slot >= 0 && armUsable(this.self.body, hand)) return { hand, slot };
    }
    return null;
  }

  /** Stands and lobs at the last-seen spot: the high arc when it can get there, else the low one. */
  private lobAt(now: number): void {
    const me = this.self;
    const it = me.intent;
    const pick = this.arcSlot();
    const at = this.targetId ? this.lastSeen.get(this.targetId) : undefined;
    if (!pick || !at) return;
    if (me.hands[pick.hand].active !== pick.slot) {
      if (pick.hand === 'right') it.switchRight = pick.slot;
      else it.switchLeft = pick.slot;
    }
    const def = GEARS.arcShot;
    const eye = me.eye;
    const point = { x: at.x, y: at.y + 1.3, z: at.z };
    const high = d2(eye, point) <= LOB_HIGH_MAX;
    const pitch = launchPitch(eye, point, def.projectileSpeed, def.gravity, high) ?? launchPitch(eye, point, def.projectileSpeed, def.gravity, false);
    if (pitch === null) return;
    it.yaw = yawTo(eye, point) + this.aimErr.yaw;
    it.pitch = pitch + this.aimErr.pitch;
    it.split = 4;
    const ready = usableGear(me.hands, pick.hand, me.body, now) === 'arcShot' && def.cost < me.body.gauge;
    this.fireToggle = ready ? !this.fireToggle : false;
    if (pick.hand === 'right') it.useRight = this.fireToggle;
    else it.useLeft = this.fireToggle;
  }

  /**
   * Hunting with at least half the gauge: switch to the cloak and press it once. Engaging switches away or fires,
   * either of which ends it.
   */
  private cloakUp(now: number): void {
    const me = this.self;
    if (me.cloaked || me.body.gauge / me.body.maxGauge < CLOAK_GAUGE_RATIO) return;
    for (const hand of ['right', 'left'] as const) {
      const slot = me.hands[hand].slots.indexOf('cloak');
      if (slot < 0 || !armUsable(me.body, hand)) continue;
      if (me.hands[hand].active !== slot) {
        if (hand === 'right') me.intent.switchRight = slot;
        else me.intent.switchLeft = slot;
      } else if (usableGear(me.hands, hand, me.body, now) === 'cloak') {
        if (hand === 'right') me.intent.useRight = true;
        else me.intent.useLeft = true;
      }
      return;
    }
  }

  /** The target moved under 1 m in the last 0.5 s, or faces more than 60° away from this AI. */
  private targetSteady(target: Combatant, now: number): boolean {
    if (this.steadyFor !== target.id) {
      this.steadyTrail = [];
      this.steadyFor = target.id;
    }
    this.steadyTrail.push({ t: now, pos: target.feet });
    while (this.steadyTrail.length > 1 && this.steadyTrail[1].t <= now - STEADY_SEC) this.steadyTrail.shift();
    if (d3(this.steadyTrail[0].pos, target.feet) < STEADY_MOVE) return true;
    let off = Math.abs(yawTo(target.feet, this.self.feet) - target.yaw) % (2 * Math.PI);
    if (off > Math.PI) off = 2 * Math.PI - off;
    return off > LOOKING_AWAY;
  }

  /** A blast suits a target behind a raised shield, or one with a wall within 2 m of its chest. */
  private blastWorthy(target: Combatant): boolean {
    if (this.ctx.shieldUp?.(target)) return true;
    const c = target.chest;
    for (const [dx, dz] of BLAST_PROBES) {
      if (this.ctx.world.raycast(c, { x: c.x + dx * 2, y: c.y, z: c.z + dz * 2 }).hit) return true;
    }
    return false;
  }

  /** Holds fire where shots mostly miss, to save gauge (it is both health and ammunition). */
  private worthFiring(gear: GearId, dist: number): boolean {
    return dist <= FIRE_MAX[gear];
  }

  private bladeSlot(armOk: { right: boolean; left: boolean }): { hand: Hand; slot: number } | null {
    for (const hand of ['right', 'left'] as const) {
      const slots = this.self.hands[hand].slots;
      const slot = slots.indexOf('blade') >= 0 ? slots.indexOf('blade') : slots.indexOf('lance');
      if (armOk[hand] && slot >= 0) return { hand, slot };
    }
    return null;
  }

  private delayedChest(target: Combatant, now: number): Vec3 {
    if (this.trailFor !== target.id) {
      this.trail = [];
      this.trailFor = target.id;
    }
    this.trail.push({ t: now, pos: target.chest });
    const want = now - this.ctx.skill.reactionSec;
    while (this.trail.length > 1 && this.trail[1].t <= want) this.trail.shift();
    return this.trail[0].pos;
  }

  private patrol(now: number): void {
    const me = this.self;
    if (!this.patrolPoint || d2(me.feet, this.patrolPoint) < 3) this.patrolPoint = this.pickGroundPoint({ x: 0, y: 0, z: 0 }, PATROL_RADIUS);
    if (this.patrolPoint) this.moveTo(this.patrolPoint, 2, now, true);
  }

  private pickRetreat(): Vec3 | null {
    const me = this.self;
    const threatId = this.targetId;
    const threat = threatId ? this.ctx.all().find((c) => c.id === threatId) : undefined;
    if (!threat) return null;
    const f = me.feet;
    const away = { x: f.x - threat.feet.x, z: f.z - threat.feet.z };
    const len = Math.hypot(away.x, away.z) || 1;
    const p = this.ctx.world.closestWalkable({ x: f.x + (away.x / len) * RETREAT_DIST, y: 0, z: f.z + (away.z / len) * RETREAT_DIST });
    return p.y < 1 ? p : this.pickGroundPoint(f, RETREAT_DIST);
  }

  /** A seeded ground-level navmesh point within `radius` of `center`, or null. */
  private pickGroundPoint(center: Vec3, radius: number): Vec3 | null {
    const { world, rng } = this.ctx;
    const half = world.halfSize - 4;
    for (let k = 0; k < 20; k++) {
      const a = rng.range(0, Math.PI * 2);
      const r = radius * Math.sqrt(rng.next());
      const x = Math.max(-half, Math.min(half, center.x + Math.cos(a) * r));
      const z = Math.max(-half, Math.min(half, center.z + Math.sin(a) * r));
      const p = world.closestWalkable({ x, y: 0, z });
      if (p.y < 1 && d2(p, { x, y: 0, z }) < 6) return p;
    }
    return null;
  }

  /**
   * Follows a navmesh path to `goal`. Off the navmesh, the nearest walkable point comes first. When the goal is
   * not connected to where we stand (a rooftop, say), we head straight for it — walking off a roof edge is fine.
   */
  private moveTo(goal: Vec3, arrive: number, now: number, faceMove: boolean, dash = false): void {
    const me = this.self;
    const f = me.feet;
    if (d2(f, goal) <= arrive) {
      this.stuckFrom = null;
      return;
    }
    if (!this.pathGoal || d3(goal, this.pathGoal) > REPATH_MOVE || now - this.pathAt > REPATH_SEC) this.replan(goal, now);
    while (this.pathIdx < this.path.length - 1 && d2(f, this.path[this.pathIdx]) < WAYPOINT_REACHED) this.pathIdx++;
    const wp = this.path[this.pathIdx] ?? goal;
    this.steer({ x: wp.x - f.x, y: 0, z: wp.z - f.z }, faceMove);
    me.intent.dash = dash || d2(f, goal) > DASH_BEYOND;

    // Stuck against something: jump (low roofs and covers are within reach) and plan again.
    if (!this.stuckFrom || now - this.stuckFrom.t >= STUCK_SEC) {
      if (this.stuckFrom && d2(f, this.stuckFrom.pos) < STUCK_MOVE) {
        me.intent.jump = true;
        this.pathAt = -Infinity;
      }
      this.stuckFrom = { pos: f, t: now };
    }
  }

  private replan(goal: Vec3, now: number): void {
    const { world } = this.ctx;
    const f = this.self.feet;
    this.pathGoal = { ...goal };
    this.pathAt = now;
    this.pathIdx = 0;
    const start = world.closestWalkable(f);
    if (d3(start, f) > OFF_MESH) {
      this.path = [start];
      return;
    }
    const end = world.closestWalkable(goal);
    const raw = world.nav.computePath(start, end);
    const path = raw.map((p) => ({ x: p.x, y: p.y, z: p.z }));
    const last = path[path.length - 1];
    this.path = !last || d2(last, goal) > DISCONNECTED ? [goal] : path;
  }

  /** Moves along a world direction; facing it when `faceMove`, else keeping the current aim and side-stepping. */
  private steer(dir: Vec3, faceMove: boolean): void {
    const it = this.self.intent;
    const len = Math.hypot(dir.x, dir.z);
    if (len < 1e-6) return;
    const x = dir.x / len;
    const z = dir.z / len;
    if (faceMove) {
      it.yaw = Math.atan2(x, z);
      it.pitch = 0;
      it.moveX = 0;
      it.moveZ = 1;
      return;
    }
    const r = right(it.yaw);
    const fw = forward(it.yaw);
    it.moveX = x * r.x + z * r.z;
    it.moveZ = x * fw.x + z * fw.z;
  }
}
