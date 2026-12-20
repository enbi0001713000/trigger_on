import { cycleSwitch, requestSwitch } from '../core/loadout';
import type { Hand } from '../core/types';
import { GEARS } from '../data/gears';
import type { MatchRules } from '../data/rules';
import type { CombatSystem } from './combat';
import type { Combatant } from './combatant';
import type { SupportSystem } from './support';
import type { WireSystem } from './wires';

const HANDS: Hand[] = ['right', 'left'];

/**
 * Turns each combatant's intent into gear actions: slot switches, then press/hold of each hand.
 * Support gear is handled for everyone before any attack, so a shield raised this tick blocks this tick's shots.
 */
export class GearInput {
  private readonly prevHeld = new Map<string, boolean>();

  constructor(
    private readonly rules: MatchRules,
    private readonly combat: CombatSystem,
    private readonly support: SupportSystem,
    private readonly wires: WireSystem | null = null,
  ) {}

  process(all: Combatant[], now: number): void {
    const uses: { c: Combatant; hand: Hand; pressed: boolean; held: boolean; released: boolean; isSupport: boolean; isWire: boolean }[] = [];
    for (const c of all) {
      if (c.isOut) continue;
      c.split = c.intent.split;
      for (const hand of HANDS) {
        const sw = hand === 'right' ? c.intent.switchRight : c.intent.switchLeft;
        if (sw === -1) cycleSwitch(c.hands, hand, now, this.rules);
        else if (sw !== null) requestSwitch(c.hands, hand, sw, now, this.rules);
        const held = hand === 'right' ? c.intent.useRight : c.intent.useLeft;
        const key = `${c.id}:${hand}`;
        const was = this.prevHeld.get(key) ?? false;
        const pressed = held && !was;
        const released = !held && was;
        this.prevHeld.set(key, held);
        const slot = c.hands[hand];
        const gear = slot.slots[slot.active];
        uses.push({ c, hand, pressed, held, released, isSupport: gear !== null && GEARS[gear].kind === 'support', isWire: gear === 'wire' });
      }
    }
    for (const u of uses) {
      if (!u.isSupport) continue;
      this.support.handleUse(u.c, u.hand, u.pressed, u.held, now);
      if (u.isWire) this.wires?.handleUse(u.c, u.hand, u.pressed, now);
    }
    for (const u of uses) if (!u.isSupport) this.combat.handleUse(u.c, u.hand, u.pressed, u.held, now, all, u.released);
  }
}
