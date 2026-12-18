import type { Hand } from './types';
import { armUsable, type BodyState } from './body';
import { GEARS, type GearId } from '../data/gears';
import type { MatchRules } from '../data/rules';

/** Four slots per hand. */
export interface Loadout {
  right: (GearId | null)[];
  left: (GearId | null)[];
}

export interface HandSlot {
  slots: (GearId | null)[];
  active: number;
  switchingUntil: number;
  /** Cooldown: the active gear cannot fire before this time. */
  readyAt: number;
}

export interface HandsState {
  right: HandSlot;
  left: HandSlot;
}

function makeSlot(slots: (GearId | null)[]): HandSlot {
  const first = slots.findIndex((s) => s !== null);
  return { slots: [...slots], active: first < 0 ? 0 : first, switchingUntil: 0, readyAt: 0 };
}

export function createHands(loadout: Loadout): HandsState {
  return { right: makeSlot(loadout.right), left: makeSlot(loadout.left) };
}

export function requestSwitch(hands: HandsState, hand: Hand, index: number, now: number, rules: MatchRules): void {
  const h = hands[hand];
  if (index < 0 || index >= h.slots.length || h.slots[index] === null || index === h.active) return;
  h.active = index;
  h.switchingUntil = now + rules.switchDelay;
}

export function cycleSwitch(hands: HandsState, hand: Hand, now: number, rules: MatchRules): void {
  const h = hands[hand];
  const n = h.slots.length;
  for (let step = 1; step < n; step++) {
    const i = (h.active + step) % n;
    if (h.slots[i] !== null) {
      requestSwitch(hands, hand, i, now, rules);
      return;
    }
  }
}

function activeGear(h: HandSlot): GearId | null {
  return h.slots[h.active] ?? null;
}

/** The hand holding an active two-handed gear that both arms can hold, or null. Right is checked first. */
export function twoHandedActive(hands: HandsState, body: BodyState, _now: number): Hand | null {
  if (!armUsable(body, 'right') || !armUsable(body, 'left')) return null;
  for (const hand of ['right', 'left'] as const) {
    const g = activeGear(hands[hand]);
    if (g && GEARS[g].twoHanded) return hand;
  }
  return null;
}

export function usableGear(hands: HandsState, hand: Hand, body: BodyState, now: number): GearId | null {
  if (body.out || !armUsable(body, hand)) return null;
  const h = hands[hand];
  if (now < h.switchingUntil) return null;
  const g = activeGear(h);
  if (!g) return null;
  if (GEARS[g].twoHanded) {
    const other: Hand = hand === 'right' ? 'left' : 'right';
    if (!armUsable(body, other)) return null;
  }
  const holder = twoHandedActive(hands, body, now);
  if (holder !== null && holder !== hand) return null;
  return g;
}
