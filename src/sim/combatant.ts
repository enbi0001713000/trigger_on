import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { CharacterSupportedState, PhysicsCharacterController } from '@babylonjs/core/Physics/v2/characterController.js';
import { createBody, moveMultipliers, type BodyState } from '../core/body';
import { createHands, type HandsState, type Loadout } from '../core/loadout';
import { DEFAULT_SPLIT, type SplitCount } from '../core/split';
import { emptyIntent, forward, right, type Hand, type Intent, type Order, type TeamId, type Vec3 } from '../core/types';
import type { MatchRules } from '../data/rules';
import { GRAVITY_Y, LAYER_CHARACTER, LAYER_STATIC, LAYER_WIRE, type World } from './world';

export interface MemberDef {
  id: string;
  name: string;
  team: TeamId;
  maxGauge: number;
  loadout: Loadout;
}

export const MOVE = {
  run: 7,
  dash: 11,
  jumpSpeed: 15.5,
  /** In the air, horizontal velocity eases toward the input at this fraction of ground responsiveness. */
  airControl: 0.6,
  capsuleHeight: 1.75,
  capsuleRadius: 0.35,
  fallResetY: -20,
};
/** On a wire, running across it goes at this fraction of the speed. */
const WIRE_SIDEWAYS = 0.3;

/** Rate (1/s) at which air control eases horizontal velocity toward the input, before the airControl factor. */
const AIR_EASE = 8;
const DOWN = new Vector3(0, -1, 0);
const GRAVITY = new Vector3(0, GRAVITY_Y, 0);

export class Combatant {
  readonly id: string;
  readonly team: TeamId;
  body: BodyState;
  hands: HandsState;
  intent: Intent = emptyIntent();
  order: Order = { kind: 'free' };
  yaw = 0;
  pitch = 0;
  lastDamagedAt = -Infinity;
  /** Who dealt the latest damage (shield blocks included). */
  lastDamagedBy: string | null = null;
  /** Pellets per shooter volley (set from the intent each tick). */
  split: SplitCount = DEFAULT_SPLIT;
  /** When each hand last threw a dagger (read by the view to play the throw). */
  thrownAt: Record<Hand, number> = { right: -Infinity, left: -Infinity };
  /** Cloaked: hard to see beyond the cloak's reveal range. Toggled by the cloak in `cloakHand`. */
  cloaked = false;
  cloakHand: Hand | null = null;
  /** Standing on a wire: its horizontal direction. Sideways running is damped while set. */
  wireAssist: Vec3 | null = null;
  /** Held by a wire slide: placed each tick instead of moved by physics. */
  private attached = false;

  private controller: PhysicsCharacterController | null;
  private vy = 0;
  /** True from a jump or launch until the vertical velocity turns downward, so the ground check cannot cancel it. */
  private rising = false;
  private onGround = false;
  private readonly velocity = new Vector3();
  /** Seconds of slowed running left (after a lance thrust), and the speed factor meanwhile. */
  private slowLeft = 0;
  private slowFactor = 1;

  constructor(
    private readonly world: World,
    readonly member: MemberDef,
    spawnFeet: Vec3,
    private readonly rules: MatchRules,
  ) {
    this.id = member.id;
    this.team = member.team;
    this.body = createBody(member.maxGauge, rules);
    this.hands = createHands(member.loadout);
    this.controller = new PhysicsCharacterController(
      new Vector3(spawnFeet.x, spawnFeet.y + MOVE.capsuleHeight / 2, spawnFeet.z),
      { capsuleHeight: MOVE.capsuleHeight, capsuleRadius: MOVE.capsuleRadius },
      world.scene,
    );
    this.controller.shape.filterMembershipMask = LAYER_CHARACTER;
    this.controller.shape.filterCollideMask = LAYER_STATIC | LAYER_WIRE;
    this.lastFeet = { ...spawnFeet };
  }

  /** Where the feet were when the controller was retired. */
  private lastFeet: Vec3;

  get feet(): Vec3 {
    if (!this.controller) return { ...this.lastFeet };
    const p = this.controller.getPosition();
    return { x: p.x, y: p.y - MOVE.capsuleHeight / 2, z: p.z };
  }

  get eye(): Vec3 {
    const f = this.feet;
    return { x: f.x, y: f.y + 1.6, z: f.z };
  }

  get chest(): Vec3 {
    const f = this.feet;
    return { x: f.x, y: f.y + 1.3, z: f.z };
  }

  /** Standing on something as of the last step (false while rising from a jump or launch). */
  get grounded(): boolean {
    return this.onGround && !this.rising;
  }

  get isOut(): boolean {
    return this.body.out;
  }

  step(dt: number): void {
    if (this.isOut || !this.controller) return;
    const cc = this.controller;
    this.yaw = this.intent.yaw;
    this.pitch = this.intent.pitch;
    if (this.attached) return;

    const mult = moveMultipliers(this.body, this.rules);
    let mx = this.intent.moveX;
    let mz = this.intent.moveZ;
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }
    let speed = (this.intent.dash ? MOVE.dash : MOVE.run) * mult.speed;
    if (this.slowLeft > 0) {
      speed *= this.slowFactor;
      this.slowLeft = Math.max(0, this.slowLeft - dt);
    }
    const r = right(this.yaw);
    const f = forward(this.yaw);
    let wantX = (r.x * mx + f.x * mz) * speed;
    let wantZ = (r.z * mx + f.z * mz) * speed;
    const a = this.wireAssist;
    if (a) {
      // On a wire: keep running along it, damp running off its side.
      const along = wantX * a.x + wantZ * a.z;
      wantX = along * a.x + (wantX - along * a.x) * WIRE_SIDEWAYS;
      wantZ = along * a.z + (wantZ - along * a.z) * WIRE_SIDEWAYS;
    }

    if (this.rising && this.vy <= 0) this.rising = false;
    const support = cc.checkSupport(dt, DOWN);
    const grounded = !this.rising && support.supportedState === CharacterSupportedState.SUPPORTED;
    this.onGround = grounded;
    const current = cc.getVelocity();
    let vx: number;
    let vz: number;
    if (grounded) {
      vx = wantX;
      vz = wantZ;
      this.vy = 0;
      if (this.intent.jump && mult.jump > 0) {
        this.vy = MOVE.jumpSpeed * mult.jump;
        this.rising = true;
      }
    } else {
      const k = 1 - Math.exp(-AIR_EASE * MOVE.airControl * dt);
      vx = current.x + (wantX - current.x) * k;
      vz = current.z + (wantZ - current.z) * k;
      this.vy += GRAVITY_Y * dt;
    }
    this.velocity.set(vx, this.vy, vz);
    cc.setVelocity(this.velocity);
    cc.integrate(dt, support, GRAVITY);
    // A ceiling or landing stops vertical motion.
    const after = cc.getVelocity();
    if (Math.abs(after.y) < Math.abs(this.vy) - 1e-3) this.vy = after.y;

    const feet = this.feet;
    if (feet.y < MOVE.fallResetY) this.teleport(this.world.closestWalkable({ x: feet.x, y: 0, z: feet.z }));
  }

  teleport(feet: Vec3): void {
    this.lastFeet = { ...feet };
    if (!this.controller) return;
    this.controller.setPosition(new Vector3(feet.x, feet.y + MOVE.capsuleHeight / 2, feet.z));
    this.controller.setVelocity(Vector3.Zero());
    this.vy = 0;
    this.rising = false;
  }

  /** Ends the cloak, if it is on. */
  uncloak(): void {
    this.cloaked = false;
    this.cloakHand = null;
  }

  /** Runs at `factor` of normal speed for the next `sec` seconds. */
  slow(sec: number, factor: number): void {
    this.slowLeft = sec;
    this.slowFactor = factor;
  }

  /** Held by a wire slide: the feet are put at `feet`, and physics leaves the body alone until detach. */
  attach(feet: Vec3): void {
    this.attached = true;
    this.lastFeet = { ...feet };
    if (!this.controller) return;
    this.controller.setPosition(new Vector3(feet.x, feet.y + MOVE.capsuleHeight / 2, feet.z));
    this.controller.setVelocity(Vector3.Zero());
    this.vy = 0;
    this.rising = false;
    this.onGround = false;
  }

  /** Let go of a wire, flying on at `vel` as if airborne. */
  detach(vel: Vec3): void {
    this.attached = false;
    if (!this.controller) return;
    this.velocity.set(vel.x, vel.y, vel.z);
    this.controller.setVelocity(this.velocity);
    this.vy = vel.y;
    this.rising = vel.y > 0;
    this.onGround = false;
  }

  /** An upward kick (jump pad). */
  launch(vy: number): void {
    this.vy = vy;
    this.rising = true;
  }

  /** On going out: remove the controller so the body no longer takes part in the world. */
  retire(): void {
    if (!this.controller) return;
    this.lastFeet = this.feet;
    this.controller.dispose();
    this.controller = null;
  }
}
