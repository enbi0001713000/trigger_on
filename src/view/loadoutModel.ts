import type { Hand } from '../core/types';
import { validateLoadout, type Loadout } from '../core/loadout';
import { EDITABLE_GEARS, GEARS, type GearId } from '../data/gears';
import { GEAR_BLURB } from './text';

const copy = (squad: Loadout[]): Loadout[] => squad.map((l) => ({ right: [...l.right], left: [...l.left] }));

export const MEMBER_LABELS = ['青-1', '青-2', '青-3'];
export const NONE_LABEL = 'なし';

export function slotLabel(g: GearId | null): string {
  return g ? GEARS[g].name : NONE_LABEL;
}

/** The pick list: なし first, then every editable gear with its one-line blurb. */
export function gearChoices(): { gear: GearId | null; name: string; blurb: string }[] {
  return [{ gear: null, name: NONE_LABEL, blurb: '' }, ...EDITABLE_GEARS.map((g) => ({ gear: g, name: GEARS[g].name, blurb: GEAR_BLURB[g] }))];
}

/** The loadout screen's working copy of blue's three loadouts. */
export class LoadoutDraft {
  squad: Loadout[];

  constructor(squad: Loadout[]) {
    this.squad = copy(squad);
  }

  set(member: number, hand: Hand, slot: number, gear: GearId | null): void {
    const h = this.squad[member]?.[hand];
    if (h && slot >= 0 && slot < h.length) h[slot] = gear;
  }

  load(squad: Loadout[]): void {
    this.squad = copy(squad);
  }

  snapshot(): Loadout[] {
    return copy(this.squad);
  }

  /** The first member that breaks the rules, or null. */
  error(): { member: number; reason: string } | null {
    for (const [member, l] of this.squad.entries()) {
      const reason = validateLoadout(l);
      if (reason) return { member, reason };
    }
    return null;
  }

  errorText(): string {
    const e = this.error();
    return e ? `${MEMBER_LABELS[e.member]}: ${e.reason}` : '';
  }
}
