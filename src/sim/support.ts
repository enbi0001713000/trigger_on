import { spendGauge } from '../core/body';
import { usableGear } from '../core/loadout';
import { forward, type Hand, type TeamId, type Vec3 } from '../core/types';
import { GEARS } from '../data/gears';
import type { MatchRules } from '../data/rules';
import type { Blocker } from './combat';
import type { Combatant } from './combatant';

export interface JumpPad {
  id: number;
  team: TeamId;
  pos: Vec3;
  expiresAt: number;
}

export const SHIELD_RADIUS = 1.0;
export const PAD_RADIUS = 1.2;
const HANDS: Hand[] = ['right', 'left'];

export class SupportSystem {
  readonly pads: JumpPad[] = [];
  private nextId = 1;
  private readonly held = new Map<string, boolean>();
  /** Combatants launched by a pad who have not landed yet. */
  private readonly airborne = new Set<string>();

  constructor(readonly rules: MatchRules) {}

  /**
   * Records whether the hand is held (for the shield); on the press edge, places a jump pad or toggles the cloak
   * (which needs the cloak's minimum gauge to come on).
   */
  handleUse(c: Combatant, hand: Hand, pressed: boolean, held: boolean, now: number): void {
    this.held.set(`${c.id}:${hand}`, held);
    if (!pressed || c.isOut) return;
    const gear = usableGear(c.hands, hand, c.body, now);
    if (gear === 'cloak') {
      if (c.cloaked) c.uncloak();
      else if (c.body.gauge >= GEARS.cloak.minGauge) {
        c.cloaked = true;
        c.cloakHand = hand;
      }
      return;
    }
    if (gear !== 'jumpPad') return;
    const def = GEARS.jumpPad;
    const slot = c.hands[hand];
    if (now < slot.readyAt || !spendGauge(c.body, def.cost)) return;
    slot.readyAt = now + def.cooldown;
    this.pads.push({ id: this.nextId++, team: c.team, pos: c.feet, expiresAt: now + def.lifetime });
  }

  tick(now: number, all: Combatant[], dt: number): void {
    for (let i = this.pads.length - 1; i >= 0; i--) if (now >= this.pads[i].expiresAt) this.pads.splice(i, 1);
    for (const c of all) this.tickCloak(c, now, dt);
    for (const c of all) {
      if (c.isOut) {
        this.airborne.delete(c.id);
        continue;
      }
      if (this.airborne.has(c.id)) {
        if (!c.grounded) continue;
        this.airborne.delete(c.id);
      }
      const f = c.feet;
      const pad = this.pads.find(
        (p) => p.team === c.team && Math.hypot(p.pos.x - f.x, p.pos.z - f.z) <= PAD_RADIUS && Math.abs(p.pos.y - f.y) < 1,
      );
      if (pad) {
        c.launch(GEARS.jumpPad.launchSpeed);
        this.airborne.add(c.id);
      }
    }
  }

  /**
   * The cloak drains its gauge cost straight from the gauge, never below its minimum. It ends instead when the
   * gauge would fall below that, when its hand no longer holds a usable cloak, when a shield is raised, or on out.
   */
  private tickCloak(c: Combatant, now: number, dt: number): void {
    if (!c.cloaked) return;
    const def = GEARS.cloak;
    const hand = c.cloakHand;
    const drain = def.drainPerSec * dt;
    if (
      c.isOut ||
      !hand ||
      usableGear(c.hands, hand, c.body, now) !== 'cloak' ||
      this.shieldHand(c, now) !== null ||
      c.body.gauge - drain < def.minGauge
    ) {
      c.uncloak();
      return;
    }
    c.body.gauge -= drain;
  }

  shieldActive(c: Combatant, now: number): boolean {
    return this.shieldHand(c, now) !== null;
  }

  /** Discs in front of every combatant holding a usable shield. */
  blockers(all: Combatant[], now: number): Blocker[] {
    const out: Blocker[] = [];
    for (const c of all) {
      if (c.isOut || this.shieldHand(c, now) === null) continue;
      const dir = forward(c.yaw, c.pitch);
      const chest = c.chest;
      const reach = GEARS.shield.range;
      out.push({
        owner: c,
        center: { x: chest.x + dir.x * reach, y: chest.y + dir.y * reach, z: chest.z + dir.z * reach },
        normal: dir,
        r: SHIELD_RADIUS,
        absorbRatio: GEARS.shield.absorbRatio,
      });
    }
    return out;
  }

  private shieldHand(c: Combatant, now: number): Hand | null {
    for (const hand of HANDS) {
      if (this.held.get(`${c.id}:${hand}`) && usableGear(c.hands, hand, c.body, now) === 'shield') return hand;
    }
    return null;
  }
}
