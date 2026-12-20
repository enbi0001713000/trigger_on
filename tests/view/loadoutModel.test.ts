import { describe, expect, test } from 'vitest';
import { DEFAULT_BLUE } from '../../src/data/teams';
import { LoadoutDraft, gearChoices, slotLabel } from '../../src/view/loadoutModel';

describe('loadout draft', () => {
  test('three members with eight slots each, filled from the squad', () => {
    const d = new LoadoutDraft(DEFAULT_BLUE);
    expect(d.squad).toHaveLength(3);
    for (const l of d.squad) {
      expect(l.right).toHaveLength(4);
      expect(l.left).toHaveLength(4);
    }
    expect(slotLabel(d.squad[0].right[0])).toBe('ブレード');
    expect(slotLabel(d.squad[0].right[3])).toBe('なし');
  });

  test('picking a gear updates the draft and leaves the given squad untouched', () => {
    const d = new LoadoutDraft(DEFAULT_BLUE);
    d.set(0, 'right', 0, 'lance');
    expect(d.squad[0].right[0]).toBe('lance');
    expect(DEFAULT_BLUE[0].right[0]).toBe('blade');
    const snap = d.snapshot();
    d.set(0, 'right', 0, 'blade');
    expect(snap[0].right[0]).toBe('lance');
  });

  test('an empty member gives the reason, naming the member', () => {
    const d = new LoadoutDraft(DEFAULT_BLUE);
    for (const hand of ['right', 'left'] as const) for (let i = 0; i < 4; i++) d.set(1, hand, i, null);
    expect(d.error()).toEqual({ member: 1, reason: 'ギアを1つ以上入れてください' });
    expect(d.errorText()).toBe('青-2: ギアを1つ以上入れてください');
    d.set(1, 'left', 2, 'wire');
    expect(d.error()).toBeNull();
    expect(d.errorText()).toBe('');
  });

  test('the same gear twice in one hand is refused', () => {
    const d = new LoadoutDraft(DEFAULT_BLUE);
    d.set(2, 'right', 2, 'sniperRifle');
    expect(d.errorText()).toBe('青-3: 同じ手に同じギアは1つまでです');
  });

  test('loading a preset replaces the draft with a copy', () => {
    const d = new LoadoutDraft(DEFAULT_BLUE);
    const preset = new LoadoutDraft(DEFAULT_BLUE);
    preset.set(0, 'left', 3, 'cloak');
    d.load(preset.snapshot());
    expect(d.squad[0].left[3]).toBe('cloak');
  });

  test('the pick list is the fourteen gears plus なし, each with a blurb', () => {
    const c = gearChoices();
    expect(c).toHaveLength(15);
    expect(c[0]).toEqual({ gear: null, name: 'なし', blurb: '' });
    expect(c.find((x) => x.gear === 'wire')?.blurb).toContain('AIの仲間は使いません');
    for (const x of c.slice(1)) expect(x.blurb.length).toBeGreaterThan(0);
  });
});
