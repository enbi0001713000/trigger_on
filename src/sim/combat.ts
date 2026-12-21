import { absorbWithShield, applyHit, spendGauge, type Hit, type HitOutcome } from '../core/body';
import { raycastBody, segmentDisc } from '../core/hitGeometry';
import { usableGear } from '../core/loadout';
import { launchPitch } from '../core/ballistics';
import { arcPitch } from './aim';
import type { Rng } from '../core/rng';
import { forward, type Hand, type PartId, type Vec3 } from '../core/types';
import { blastRadiusFor, pelletDamage, splitPattern } from '../core/split';
import { GEARS, type GearId } from '../data/gears';
import type { MatchRules } from '../data/rules';
import type { Combatant } from './combatant';
import type { World } from './world';

export interface DamageEvent {
  victim: Combatant;
  attacker: Combatant;
  hit: Hit;
  outcome: HitOutcome;
  time: number;
}

/** A gear was fired. AI uses these to hear where shots come from. */
export interface ShotEvent {
  shooter: Combatant;
  gear: GearId;
  from: Vec3;
  time: number;
}

export interface Projectile {
  id: number;
  owner: Combatant;
  gear: GearId;
  pos: Vec3;
  vel: Vec3;
  travelled: number;
  targetId: string | null;
  alive: boolean;
  /** Damage of this one pellet or round, fixed when it is fired. */
  damage: number;
  /** m/s² downward; 0 flies straight. */
  gravity: number;
  /** Path length after which it vanishes. */
  range: number;
  /** A blast pellet's radius, fixed when it is fired; absent for pellets that do not explode. */
  blastR?: number;
  /** Flies through shields (the heavy rifle's round). */
  pierce?: boolean;
}

/** A blast that went off: drawn by the view, pruned after BLAST_LIFE seconds. */
export interface Blast {
  pos: Vec3;
  r: number;
  time: number;
}

/** A shield disc. Task 9 supplies these. */
export interface Blocker {
  owner: Combatant;
  center: Vec3;
  normal: Vec3;
  r: number;
  absorbRatio: number;
}

export interface CombatHooks {
  onDamage(e: DamageEvent): void;
  onShot(e: ShotEvent): void;
  blockers(): Blocker[];
}

export interface Flash {
  from: Vec3;
  to: Vec3;
  time: number;
  gear: GearId;
}

const BLADE_DELAY = 0.15;
const BLADE_SHOULDER_Y = 1.45;
const BLADE_HALF_ARC_RAYS = 3; // 7 rays in all
const FLASH_LIFE = 0.3;
const BLAST_LIFE = 0.4;
/** A blast's centre sits this far back along the pellet's flight from what it struck, so a wall face hurts what is in front of it. */
const BLAST_PULLBACK = 0.15;
const DEG = Math.PI / 180;
/** How far the crosshair's line reaches, in metres: the longest gear range. */
export const AIM_REACH = 400;

const add = (p: Vec3, q: Vec3): Vec3 => ({ x: p.x + q.x, y: p.y + q.y, z: p.z + q.z });
const sub = (p: Vec3, q: Vec3): Vec3 => ({ x: p.x - q.x, y: p.y - q.y, z: p.z - q.z });
const scale = (p: Vec3, s: number): Vec3 => ({ x: p.x * s, y: p.y * s, z: p.z * s });
const dot = (p: Vec3, q: Vec3): number => p.x * q.x + p.y * q.y + p.z * q.z;
const len = (p: Vec3): number => Math.hypot(p.x, p.y, p.z);
const lerp = (p: Vec3, q: Vec3, t: number): Vec3 => add(p, scale(sub(q, p), t));

function yawPitchOf(d: Vec3): { yaw: number; pitch: number } {
  return { yaw: Math.atan2(d.x, d.z), pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)) };
}

/** Turns unit vector `u` toward unit vector `w` by at most `maxAngle` radians. */
function turnToward(u: Vec3, w: Vec3, maxAngle: number): Vec3 {
  const c = Math.max(-1, Math.min(1, dot(u, w)));
  const angle = Math.acos(c);
  if (angle <= maxAngle || angle < 1e-6) return w;
  const s = Math.sin(angle);
  const t = maxAngle / angle;
  const a = Math.sin((1 - t) * angle) / s;
  const b = Math.sin(t * angle) / s;
  return add(scale(u, a), scale(w, b));
}

type SegmentHit =
  | { kind: 'blocker'; t: number; blocker: Blocker }
  | { kind: 'body'; t: number; victim: Combatant; part: PartId; vitalCore: boolean }
  | { kind: 'terrain'; t: number };

interface PendingSwing {
  owner: Combatant;
  gear: GearId;
  at: number;
}

export class CombatSystem {
  readonly projectiles: Projectile[] = [];
  readonly flashes: Flash[] = [];
  readonly blasts: Blast[] = [];
  private nextId = 1;
  private swings: PendingSwing[] = [];
  /** Throwing dagger: when each hand's press began, keyed `id:hand`. */
  private readonly pressAt = new Map<string, number>();
  /** Throwing dagger: when each thrown dagger comes back, keyed `id:hand`. */
  private readonly returns = new Map<string, number[]>();
  /** When each id:hand started charging a heavy rifle. */
  private readonly charges = new Map<string, number>();

  constructor(
    private readonly world: World,
    private readonly rules: MatchRules,
    /** Reserved for spread jitter; the M1 pellet patterns are fixed. */
    readonly rng: Rng,
    private readonly hooks: CombatHooks,
  ) {}

  /**
   * Fires the hand's attack gear on the press edge, if it is usable, off cooldown and affordable. Support gear is
   * ignored here. The throwing dagger acts on the release instead: a short press slashes, a long one throws.
   */
  handleUse(c: Combatant, hand: Hand, pressed: boolean, _held: boolean, now: number, all: Combatant[], released = false): void {
    if (c.isOut) return;
    const gear = usableGear(c.hands, hand, c.body, now);
    const key = `${c.id}:${hand}`;
    if (!gear || GEARS[gear].chargeSec <= 0) this.charges.delete(key);
    if (!gear) return;
    const def = GEARS[gear];
    if (def.kind === 'support') return;
    if (gear === 'throwDagger') {
      this.handleDagger(c, hand, pressed, released, now, all);
      return;
    }
    if (def.chargeSec > 0) {
      this.handleCharge(c, hand, gear, pressed, released, now, all);
      return;
    }
    if (!pressed) return;
    const slot = c.hands[hand];
    if (now < slot.readyAt) return;
    if (!spendGauge(c.body, def.cost)) return;
    slot.readyAt = now + def.cooldown;

    const eye = c.eye;
    this.fired({ shooter: c, gear, from: eye, time: now });
    if (def.kind === 'melee') {
      this.swings.push({ owner: c, gear, at: now + BLADE_DELAY });
      if (def.slowSec > 0) c.slow(def.slowSec, def.slowFactor);
    } else if (def.kind === 'shooter') {
      this.spawnPellets(c, gear, eye, all);
    } else if (def.kind === 'sniper') {
      this.spawnRound(c, gear, eye, def.damage, all);
    }
  }

  /**
   * A charged gear (the heavy rifle): the press starts a charge when the hand is off cooldown, and the release
   * fires if the gauge pays. Under half a charge the round does half damage.
   */
  private handleCharge(c: Combatant, hand: Hand, gear: GearId, pressed: boolean, released: boolean, now: number, all: Combatant[]): void {
    const def = GEARS[gear];
    const key = `${c.id}:${hand}`;
    const slot = c.hands[hand];
    if (pressed && now >= slot.readyAt) this.charges.set(key, now);
    if (!released) return;
    const start = this.charges.get(key);
    this.charges.delete(key);
    if (start === undefined || !spendGauge(c.body, def.cost)) return;
    slot.readyAt = now + def.cooldown;
    const k = Math.min(1, (now - start) / def.chargeSec);
    const eye = c.eye;
    this.fired({ shooter: c, gear, from: eye, time: now });
    this.spawnRound(c, gear, eye, k < 0.5 ? def.damage / 2 : def.damage, all);
  }

  /** How far `c`'s `hand` has charged its heavy rifle: 0…1, and 0 when it is not charging. */
  chargeOf(c: Combatant, hand: Hand, now: number): number {
    const start = this.charges.get(`${c.id}:${hand}`);
    const gear = usableGear(c.hands, hand, c.body, now);
    if (start === undefined || !gear || GEARS[gear].chargeSec <= 0) return 0;
    return Math.min(1, (now - start) / GEARS[gear].chargeSec);
  }

  /** One sniper round: straight, fast, no gravity. */
  private spawnRound(c: Combatant, gear: GearId, eye: Vec3, damage: number, all: Combatant[]): void {
    const def = GEARS[gear];
    const aim = this.launchAim(c, gear, eye, all);
    this.projectiles.push({
      id: this.nextId++,
      owner: c,
      gear,
      pos: { ...eye },
      vel: scale(forward(aim.yaw, aim.pitch), def.projectileSpeed),
      travelled: 0,
      targetId: null,
      alive: true,
      damage,
      gravity: 0,
      range: def.range,
      ...(def.pierceShield ? { pierce: true } : {}),
    });
  }

  /**
   * The crosshair point: along `c`'s view line (from the eye plus its viewOffset, or the eye), the first enemy body,
   * shield or terrain within AIM_REACH, else the line's far end. The line starts at the eye's depth, so nothing
   * between the camera and the member counts; the member and teammates are passed through, and so is a cloaked
   * enemy beyond the reveal range (as for the lock), so the crosshair cannot find what cannot be seen.
   */
  aimPoint(c: Combatant, all: Combatant[]): Vec3 {
    const eye = c.eye;
    const dir = forward(c.yaw, c.pitch);
    const cam = c.intent.viewOffset ? add(eye, c.intent.viewOffset) : eye;
    const start = add(cam, scale(dir, Math.max(0, dot(sub(eye, cam), dir))));
    const end = add(start, scale(dir, AIM_REACH));
    const seen = all.filter((e) => !e.cloaked || len(sub(e.chest, eye)) <= GEARS.cloak.revealRange);
    const hit = this.firstHit(c, start, end, seen);
    return hit ? lerp(start, end, hit.t) : end;
  }

  /**
   * Which way an attack of `gear` leaves `from`. Without a viewOffset (AI): along `c`'s yaw and pitch. With one
   * (the player): toward the crosshair point. The arc shot picks its arc to land there (arcPitch); the thrown
   * dagger takes the low arc.
   */
  launchAim(c: Combatant, gear: GearId, from: Vec3, all: Combatant[]): { yaw: number; pitch: number } {
    if (!c.intent.viewOffset) return { yaw: c.yaw, pitch: c.pitch };
    const to = this.aimPoint(c, all);
    const d = sub(to, from);
    if (len(d) < 1e-3) return { yaw: c.yaw, pitch: c.pitch };
    const aim = yawPitchOf(d);
    const def = GEARS[gear];
    if (gear === 'arcShot') {
      aim.pitch = arcPitch(this.world, from, to, def.projectileSpeed, def.gravity, def.range);
      return aim;
    }
    const speed = gear === 'throwDagger' ? def.throwSpeed : def.projectileSpeed;
    if (def.gravity > 0 && speed > 0) {
      const p = launchPitch(from, to, speed, def.gravity, false);
      if (p !== null) aim.pitch = p;
    }
    return aim;
  }

  /** An attack went off: it ends the shooter's cloak, and others may hear it. */
  private fired(e: ShotEvent): void {
    e.shooter.uncloak();
    this.hooks.onShot(e);
  }

  /** Daggers in hand: the stock less those thrown that have not come back yet. */
  daggersReady(c: Combatant, hand: Hand, now: number): number {
    const back = this.returns.get(`${c.id}:${hand}`) ?? [];
    return GEARS.throwDagger.stock - back.filter((t) => t > now).length;
  }

  /** True while a held dagger press would throw on release: held long enough, a dagger in hand, off cooldown, paid for. */
  throwArmed(c: Combatant, hand: Hand, now: number): boolean {
    if (c.isOut || usableGear(c.hands, hand, c.body, now) !== 'throwDagger') return false;
    if (c.body.gauge <= GEARS.throwDagger.throwCost) return false;
    if (!(hand === 'right' ? c.intent.useRight : c.intent.useLeft)) return false;
    const at = this.pressAt.get(`${c.id}:${hand}`);
    if (at === undefined || now - at + 1e-9 < GEARS.throwDagger.holdSec) return false;
    return now >= c.hands[hand].readyAt && this.daggersReady(c, hand, now) > 0;
  }

  private handleDagger(c: Combatant, hand: Hand, pressed: boolean, released: boolean, now: number, all: Combatant[]): void {
    const key = `${c.id}:${hand}`;
    const def = GEARS.throwDagger;
    if (pressed) this.pressAt.set(key, now);
    if (!released) return;
    const at = this.pressAt.get(key);
    this.pressAt.delete(key);
    const slot = c.hands[hand];
    if (at === undefined || now < slot.readyAt) return;
    const eye = c.eye;
    if (now - at + 1e-9 < def.holdSec) {
      slot.readyAt = now + def.cooldown;
      this.fired({ shooter: c, gear: 'throwDagger', from: eye, time: now });
      this.swings.push({ owner: c, gear: 'throwDagger', at: now + BLADE_DELAY });
      return;
    }
    if (this.daggersReady(c, hand, now) <= 0 || !spendGauge(c.body, def.throwCost)) return;
    slot.readyAt = now + def.cooldown;
    c.thrownAt[hand] = now;
    const back = (this.returns.get(key) ?? []).filter((t) => t > now);
    back.push(now + def.returnSec);
    this.returns.set(key, back);
    this.fired({ shooter: c, gear: 'throwDagger', from: eye, time: now });
    const aim = this.launchAim(c, 'throwDagger', eye, all);
    this.projectiles.push({
      id: this.nextId++,
      owner: c,
      gear: 'throwDagger',
      pos: { ...eye },
      vel: scale(forward(aim.yaw, aim.pitch), def.throwSpeed),
      travelled: 0,
      targetId: null,
      alive: true,
      damage: def.throwDamage,
      gravity: def.gravity,
      range: def.throwRange,
    });
  }

  tick(dt: number, now: number, all: Combatant[]): void {
    const due = this.swings.filter((s) => s.at <= now);
    this.swings = this.swings.filter((s) => s.at > now);
    for (const s of due) if (!s.owner.isOut) this.resolveSwing(s.owner, s.gear, now, all);

    for (const p of this.projectiles) {
      // Shots in flight stay live after the shooter goes out.
      if (p.alive) this.moveProjectile(p, dt, now, all);
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) if (!this.projectiles[i].alive) this.projectiles.splice(i, 1);
    for (let i = this.flashes.length - 1; i >= 0; i--) if (now - this.flashes[i].time > FLASH_LIFE) this.flashes.splice(i, 1);
    for (let i = this.blasts.length - 1; i >= 0; i--) if (now - this.blasts[i].time > BLAST_LIFE) this.blasts.splice(i, 1);
  }

  /**
   * The shield pays from its owner's gauge (never below 1). That payment counts as damage from the
   * attacker; whatever the shield cannot pay goes through to the torso, never as a vital hit.
   */
  private hitShield(b: Blocker, attacker: Combatant, damage: number, now: number): void {
    const owner = b.owner;
    if (owner.isOut) return;
    const before = owner.body.gauge;
    const passed = absorbWithShield(owner.body, damage, b.absorbRatio);
    const absorbed = before - owner.body.gauge;
    const base = { part: 'torso' as const, vitalCore: false, lethal: false, attackerId: attacker.id, attackerTeam: attacker.team };
    if (absorbed > 0) {
      owner.lastDamagedAt = now;
      owner.lastDamagedBy = attacker.id;
      this.hooks.onDamage({
        victim: owner,
        attacker,
        hit: { ...base, damage: absorbed },
        outcome: { gaugeDamage: absorbed, lostLimb: null, becameOut: false },
        time: now,
      });
    }
    if (passed > 0) this.applyHitTo(owner, attacker, { ...base, damage: passed }, now);
  }

  applyHitTo(victim: Combatant, attacker: Combatant, hit: Hit, now: number): void {
    if (victim.isOut) return;
    victim.lastDamagedAt = now;
    victim.lastDamagedBy = attacker.id;
    const outcome = applyHit(victim.body, hit, this.rules);
    this.hooks.onDamage({ victim, attacker, hit, outcome, time: now });
  }

  private spawnPellets(c: Combatant, gear: GearId, eye: Vec3, all: Combatant[]): void {
    const def = GEARS[gear];
    const n = c.split;
    const offsets = splitPattern(n, def.spreadDeg * DEG);
    const aim = this.launchAim(c, gear, eye, all);
    const targetId = def.homingTurnDegPerSec > 0 ? this.lockTarget(c, eye, aim, def.lockConeDeg, all) : null;
    for (const [dy, dp] of offsets) {
      const dir = forward(aim.yaw + dy, aim.pitch + dp);
      this.projectiles.push({
        id: this.nextId++,
        owner: c,
        gear,
        pos: { ...eye },
        vel: scale(dir, def.projectileSpeed),
        travelled: 0,
        targetId,
        alive: true,
        damage: pelletDamage(def.damage, n),
        gravity: def.gravity,
        range: def.range,
        ...(def.blastRadius > 0 ? { blastR: blastRadiusFor(def.blastRadius, n) } : {}),
      });
    }
  }

  /** The nearest visible enemy within the lock cone of the aim, or null. */
  private lockTarget(c: Combatant, eye: Vec3, at: { yaw: number; pitch: number }, coneDeg: number, all: Combatant[]): string | null {
    const aim = forward(at.yaw, at.pitch);
    const cosCone = Math.cos(coneDeg * DEG);
    let best: { id: string; d: number } | null = null;
    for (const e of all) {
      if (e.isOut || e.team === c.team) continue;
      const to = sub(e.chest, eye);
      const d = len(to);
      if (d < 1e-6 || dot(to, aim) / d < cosCone) continue;
      if (e.cloaked && d > GEARS.cloak.revealRange) continue;
      if (this.world.raycast(eye, e.chest).hit) continue;
      if (!best || d < best.d) best = { id: e.id, d };
    }
    return best?.id ?? null;
  }

  private moveProjectile(p: Projectile, dt: number, now: number, all: Combatant[]): void {
    const def = GEARS[p.gear];
    if (p.gravity > 0) p.vel = { x: p.vel.x, y: p.vel.y - p.gravity * dt, z: p.vel.z };
    const speed = len(p.vel);
    if (p.targetId) {
      const target = all.find((e) => e.id === p.targetId);
      if (target && !target.isOut) {
        const to = sub(target.chest, p.pos);
        const d = len(to);
        if (d > 1e-6) {
          const dir = turnToward(scale(p.vel, 1 / speed), scale(to, 1 / d), def.homingTurnDegPerSec * DEG * dt);
          p.vel = scale(dir, speed);
        }
      }
    }
    let stepLen = speed * dt;
    const remaining = p.range - p.travelled;
    let expire = false;
    if (stepLen >= remaining) {
      stepLen = Math.max(0, remaining);
      expire = true;
    }
    const from = p.pos;
    const to = add(from, scale(p.vel, stepLen / speed));
    const hit = this.firstHit(p.owner, from, to, all, p.pierce ?? false);
    if (hit) {
      p.alive = false;
      p.pos = lerp(from, to, hit.t);
      if (p.blastR !== undefined) this.explode(p, now, all);
      else this.resolveHit(p.owner, p.gear, hit, now, p.damage);
      return;
    }
    p.pos = to;
    p.travelled += stepLen;
    if (expire) {
      p.alive = false;
      if (p.blastR !== undefined) this.explode(p, now, all);
    }
  }

  /**
   * A blast pellet goes off at `p.pos`. Every enemy of its shooter whose chest is within the radius, in clear
   * line of the centre, takes the pellet's damage, down to half at the edge, to the torso: never vital or lethal,
   * and never stopped by a shield.
   */
  private explode(p: Projectile, now: number, all: Combatant[]): void {
    const r = p.blastR!;
    const speed = len(p.vel);
    const centre = speed > 1e-6 ? sub(p.pos, scale(p.vel, BLAST_PULLBACK / speed)) : p.pos;
    this.blasts.push({ pos: centre, r, time: now });
    const attacker = p.owner;
    for (const e of all) {
      if (e.isOut || e.team === attacker.team) continue;
      const chest = e.chest;
      const d = len(sub(chest, centre));
      if (d > r || this.world.raycast(centre, chest).hit) continue;
      const damage = p.damage * (1 - (0.5 * d) / r);
      this.applyHitTo(e, attacker, { part: 'torso', vitalCore: false, damage, lethal: false, attackerId: attacker.id, attackerTeam: attacker.team }, now);
    }
  }

  /**
   * A swing sweeps rays from shoulder height across ±arcDeg/2 of the aim: 7 for a wide swing, 3 for the lance's
   * narrow thrust. Rays aim where the eye's line of sight is at the gear's reach, so the centre ray strikes what
   * the player aims at. Each enemy takes one hit: from the ray nearest the centre that reaches it.
   */
  private resolveSwing(c: Combatant, gear: GearId, now: number, all: Combatant[]): void {
    const def = GEARS[gear];
    const halfRays = def.arcDeg >= 60 ? BLADE_HALF_ARC_RAYS : 1;
    const f = c.feet;
    const shoulder = { x: f.x, y: f.y + BLADE_SHOULDER_Y, z: f.z };
    const aimPoint = c.intent.viewOffset ? this.aimPoint(c, all) : add(c.eye, scale(forward(c.yaw, c.pitch), def.range));
    const toAim = sub(aimPoint, shoulder);
    const centre = len(toAim) > 1e-3 ? yawPitchOf(toAim) : { yaw: c.yaw, pitch: c.pitch };
    const half = (def.arcDeg / 2) * DEG;
    const order = [0];
    for (let i = 1; i <= halfRays; i++) order.push(i, -i);
    const struck = new Set<string>();
    let blocked = false;
    let flashTo = add(shoulder, scale(forward(centre.yaw, centre.pitch), def.range));
    for (const i of order) {
      const dir = forward(centre.yaw + (half * i) / halfRays, centre.pitch);
      const end = add(shoulder, scale(dir, def.range));
      const hit = this.firstHit(c, shoulder, end, all);
      if (!hit) continue;
      if (hit.kind === 'body') {
        if (struck.has(hit.victim.id)) continue;
        struck.add(hit.victim.id);
        if (i === 0) flashTo = lerp(shoulder, end, hit.t);
        this.resolveHit(c, gear, hit, now);
      } else if (hit.kind === 'blocker' && !blocked && !struck.has(hit.blocker.owner.id)) {
        blocked = true;
        struck.add(hit.blocker.owner.id);
        this.resolveHit(c, gear, hit, now);
      }
    }
    this.flashes.push({ from: shoulder, to: flashTo, time: now, gear });
  }

  /**
   * Blockers (unless ignored), then enemy bodies, then terrain: whichever the segment meets first. Teammates are
   * passed through.
   */
  private firstHit(attacker: Combatant, from: Vec3, to: Vec3, all: Combatant[], ignoreBlockers = false): SegmentHit | null {
    let best: SegmentHit | null = null;
    const consider = (h: SegmentHit) => {
      if (!best || h.t < best.t) best = h;
    };
    for (const b of ignoreBlockers ? [] : this.hooks.blockers()) {
      if (b.owner.team === attacker.team || b.owner.isOut) continue;
      const t = segmentDisc(from, to, b.center, b.normal, b.r);
      if (t !== null) consider({ kind: 'blocker', t, blocker: b });
    }
    for (const e of all) {
      if (e.isOut || e.team === attacker.team) continue;
      const h = raycastBody(from, to, e.feet, e.yaw);
      if (h) consider({ kind: 'body', t: h.t, victim: e, part: h.part, vitalCore: h.vitalCore });
    }
    const r = this.world.raycast(from, to);
    if (r.hit) consider({ kind: 'terrain', t: r.fraction });
    return best;
  }

  private resolveHit(attacker: Combatant, gear: GearId, hit: SegmentHit, now: number, damage = GEARS[gear].damage): void {
    const def = GEARS[gear];
    if (hit.kind === 'terrain') return;
    if (hit.kind === 'blocker') {
      this.hitShield(hit.blocker, attacker, damage, now);
      return;
    }
    this.applyHitTo(
      hit.victim,
      attacker,
      { part: hit.part, vitalCore: hit.vitalCore, damage, lethal: def.lethal, attackerId: attacker.id, attackerTeam: attacker.team },
      now,
    );
  }

}
