import type { Hand, LimbId, PartId, TeamId } from './types';
import type { MatchRules } from '../data/rules';

export interface BodyState {
  maxGauge: number;
  gauge: number;
  limbs: Record<LimbId, { durability: number; lost: boolean }>;
  out: boolean;
  outCause: 'gauge' | 'vital' | 'self' | null;
}

export interface Hit {
  part: PartId;
  vitalCore: boolean;
  damage: number;
  lethal: boolean;
  attackerId: string;
  attackerTeam: TeamId;
}

export interface HitOutcome {
  gaugeDamage: number;
  lostLimb: LimbId | null;
  becameOut: boolean;
}

const LIMBS: LimbId[] = ['armL', 'armR', 'legL', 'legR'];

export function createBody(maxGauge: number, rules: MatchRules): BodyState {
  return {
    maxGauge,
    gauge: maxGauge,
    limbs: {
      armL: { durability: rules.armDurability, lost: false },
      armR: { durability: rules.armDurability, lost: false },
      legL: { durability: rules.legDurability, lost: false },
      legR: { durability: rules.legDurability, lost: false },
    },
    out: false,
    outCause: null,
  };
}

function isLimb(part: PartId): part is LimbId {
  return (LIMBS as PartId[]).includes(part);
}

function drain(body: BodyState, amount: number): number {
  const taken = Math.min(body.gauge, amount);
  body.gauge -= taken;
  if (body.gauge <= 0) {
    body.gauge = 0;
    body.out = true;
    body.outCause = 'gauge';
  }
  return taken;
}

export function applyHit(body: BodyState, hit: Hit, rules: MatchRules): HitOutcome {
  if (body.out) return { gaugeDamage: 0, lostLimb: null, becameOut: false };
  const vital = hit.part === 'head' || (hit.part === 'torso' && hit.vitalCore);
  if (vital && hit.lethal) {
    body.out = true;
    body.outCause = 'vital';
    return { gaugeDamage: 0, lostLimb: null, becameOut: true };
  }
  let lostLimb: LimbId | null = null;
  if (isLimb(hit.part)) {
    const limb = body.limbs[hit.part];
    if (!limb.lost) {
      limb.durability -= hit.damage;
      if (limb.durability <= 0) {
        limb.durability = 0;
        limb.lost = true;
        lostLimb = hit.part;
      }
    }
  }
  const amount = vital ? hit.damage * rules.vitalProjectileMultiplier : hit.damage;
  const gaugeDamage = drain(body, amount);
  return { gaugeDamage, lostLimb, becameOut: body.out };
}

/** Pays a gear cost from the gauge. Refused (no change) when it would bring the gauge to 0 or below. */
export function spendGauge(body: BodyState, cost: number): boolean {
  if (body.out || body.gauge <= cost) return false;
  body.gauge -= cost;
  return true;
}

/** The shield pays `damage * ratio` from the gauge, but never below 1. Returns the damage that passes through. */
export function absorbWithShield(body: BodyState, damage: number, ratio: number): number {
  const absorbed = Math.min(damage * ratio, Math.max(0, body.gauge - 1));
  body.gauge -= absorbed;
  return damage - absorbed;
}

export function tickLeak(body: BodyState, dt: number, rules: MatchRules): boolean {
  if (body.out) return false;
  const lost = LIMBS.filter((l) => body.limbs[l].lost).length;
  if (lost === 0) return false;
  drain(body, lost * rules.leakPerLimbPerSec * dt);
  return body.out;
}

export function moveMultipliers(body: BodyState, rules: MatchRules): { speed: number; jump: number } {
  const legsLost = (body.limbs.legL.lost ? 1 : 0) + (body.limbs.legR.lost ? 1 : 0);
  if (legsLost === 0) return { speed: 1, jump: 1 };
  if (legsLost === 1) return { speed: rules.oneLegSpeed, jump: rules.oneLegJump };
  return { speed: rules.noLegsSpeed, jump: 0 };
}

export function armUsable(body: BodyState, hand: Hand): boolean {
  return !body.limbs[hand === 'right' ? 'armR' : 'armL'].lost;
}
