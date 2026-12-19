import { absorbWithShield, applyHit, spendGauge, type Hit, type HitOutcome } from '../core/body';
import { raycastBody, segmentDisc } from '../core/hitGeometry';
import { usableGear } from '../core/loadout';
import type { Rng } from '../core/rng';
import { forward, type Hand, type PartId, type Vec3 } from '../core/types';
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
const DEG = Math.PI / 180;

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
  at: number;
}

export class CombatSystem {
  readonly projectiles: Projectile[] = [];
  readonly flashes: Flash[] = [];
  private nextId = 1;
  private swings: PendingSwing[] = [];

  constructor(
    private readonly world: World,
    private readonly rules: MatchRules,
    /** Reserved for spread jitter; the M1 pellet patterns are fixed. */
    readonly rng: Rng,
    private readonly hooks: CombatHooks,
  ) {}

  /** Fires the hand's attack gear on the press edge, if it is usable, off cooldown and affordable. Support gear is ignored here. */
  handleUse(c: Combatant, hand: Hand, pressed: boolean, _held: boolean, now: number, all: Combatant[]): void {
    if (!pressed || c.isOut) return;
    const gear = usableGear(c.hands, hand, c.body, now);
    if (!gear) return;
    const def = GEARS[gear];
    if (def.kind === 'support') return;
    const slot = c.hands[hand];
    if (now < slot.readyAt) return;
    if (!spendGauge(c.body, def.cost)) return;
    slot.readyAt = now + def.cooldown;

    const eye = c.eye;
    this.hooks.onShot({ shooter: c, gear, from: eye, time: now });
    if (def.kind === 'melee') {
      this.swings.push({ owner: c, at: now + BLADE_DELAY });
    } else if (def.kind === 'shooter') {
      this.spawnPellets(c, gear, eye, all);
    } else if (def.kind === 'sniper') {
      this.fireSniper(c, gear, eye, now, all);
    }
  }

  tick(dt: number, now: number, all: Combatant[]): void {
    const due = this.swings.filter((s) => s.at <= now);
    this.swings = this.swings.filter((s) => s.at > now);
    for (const s of due) if (!s.owner.isOut) this.resolveSwing(s.owner, now, all);

    for (const p of this.projectiles) {
      // Shots in flight stay live after the shooter goes out.
      if (p.alive) this.moveProjectile(p, dt, now, all);
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) if (!this.projectiles[i].alive) this.projectiles.splice(i, 1);
    for (let i = this.flashes.length - 1; i >= 0; i--) if (now - this.flashes[i].time > FLASH_LIFE) this.flashes.splice(i, 1);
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
    const s = def.spreadDeg * DEG;
    // Diamond: right, left, up, down of the aim.
    const offsets: [number, number][] = [[s, 0], [-s, 0], [0, s], [0, -s]];
    const targetId = def.homingTurnDegPerSec > 0 ? this.lockTarget(c, eye, def.lockConeDeg, all) : null;
    for (const [dy, dp] of offsets) {
      const dir = forward(c.yaw + dy, c.pitch + dp);
      this.projectiles.push({
        id: this.nextId++,
        owner: c,
        gear,
        pos: { ...eye },
        vel: scale(dir, def.projectileSpeed),
        travelled: 0,
        targetId,
        alive: true,
        damage: def.damage / offsets.length,
      });
    }
  }

  /** The nearest visible enemy within the lock cone of the aim, or null. */
  private lockTarget(c: Combatant, eye: Vec3, coneDeg: number, all: Combatant[]): string | null {
    const aim = forward(c.yaw, c.pitch);
    const cosCone = Math.cos(coneDeg * DEG);
    let best: { id: string; d: number } | null = null;
    for (const e of all) {
      if (e.isOut || e.team === c.team) continue;
      const to = sub(e.chest, eye);
      const d = len(to);
      if (d < 1e-6 || dot(to, aim) / d < cosCone) continue;
      if (this.world.raycast(eye, e.chest).hit) continue;
      if (!best || d < best.d) best = { id: e.id, d };
    }
    return best?.id ?? null;
  }

  private moveProjectile(p: Projectile, dt: number, now: number, all: Combatant[]): void {
    const def = GEARS[p.gear];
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
    const remaining = def.range - p.travelled;
    let expire = false;
    if (stepLen >= remaining) {
      stepLen = Math.max(0, remaining);
      expire = true;
    }
    const from = p.pos;
    const to = add(from, scale(p.vel, stepLen / speed));
    const hit = this.firstHit(p.owner, from, to, all);
    if (hit) {
      p.alive = false;
      p.pos = lerp(from, to, hit.t);
      this.resolveHit(p.owner, p.gear, hit, now, p.damage);
      return;
    }
    p.pos = to;
    p.travelled += stepLen;
    if (expire) p.alive = false;
  }

  private fireSniper(c: Combatant, gear: GearId, eye: Vec3, now: number, all: Combatant[]): void {
    const def = GEARS[gear];
    const to = add(eye, scale(forward(c.yaw, c.pitch), def.range));
    const hit = this.firstHit(c, eye, to, all);
    const end = hit ? lerp(eye, to, hit.t) : to;
    this.flashes.push({ from: eye, to: end, time: now, gear });
    if (hit) this.resolveHit(c, gear, hit, now);
  }

  /**
   * The blade sweeps 7 rays from shoulder height across ±arcDeg/2 of the aim. Rays aim where the eye's
   * line of sight is at blade reach, so the centre ray strikes what the player aims at. Each enemy takes
   * one hit: from the ray nearest the centre that reaches it.
   */
  private resolveSwing(c: Combatant, now: number, all: Combatant[]): void {
    const def = GEARS.blade;
    const f = c.feet;
    const shoulder = { x: f.x, y: f.y + BLADE_SHOULDER_Y, z: f.z };
    const aimPoint = add(c.eye, scale(forward(c.yaw, c.pitch), def.range));
    const centre = yawPitchOf(sub(aimPoint, shoulder));
    const half = (def.arcDeg / 2) * DEG;
    const order = [0];
    for (let i = 1; i <= BLADE_HALF_ARC_RAYS; i++) order.push(i, -i);
    const struck = new Set<string>();
    let blocked = false;
    let flashTo = add(shoulder, scale(forward(centre.yaw, centre.pitch), def.range));
    for (const i of order) {
      const dir = forward(centre.yaw + (half * i) / BLADE_HALF_ARC_RAYS, centre.pitch);
      const end = add(shoulder, scale(dir, def.range));
      const hit = this.firstHit(c, shoulder, end, all);
      if (!hit) continue;
      if (hit.kind === 'body') {
        if (struck.has(hit.victim.id)) continue;
        struck.add(hit.victim.id);
        if (i === 0) flashTo = lerp(shoulder, end, hit.t);
        this.resolveHit(c, 'blade', hit, now);
      } else if (hit.kind === 'blocker' && !blocked && !struck.has(hit.blocker.owner.id)) {
        blocked = true;
        struck.add(hit.blocker.owner.id);
        this.resolveHit(c, 'blade', hit, now);
      }
    }
    this.flashes.push({ from: shoulder, to: flashTo, time: now, gear: 'blade' });
  }

  /** Blockers, then enemy bodies, then terrain: whichever the segment meets first. Teammates are passed through. */
  private firstHit(attacker: Combatant, from: Vec3, to: Vec3, all: Combatant[]): SegmentHit | null {
    let best: SegmentHit | null = null;
    const consider = (h: SegmentHit) => {
      if (!best || h.t < best.t) best = h;
    };
    for (const b of this.hooks.blockers()) {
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
