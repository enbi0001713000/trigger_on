import { describe, expect, test } from 'vitest';
import { nextSpectateTarget } from '../../src/view/spectate';

const m = (id: string, team: string, out = false) => ({ id, team, isOut: out });

describe('nextSpectateTarget', () => {
  const player = m('blue-1', 'blue', true);

  test('cycles through living teammates', () => {
    const all = [player, m('blue-2', 'blue'), m('blue-3', 'blue'), m('red-1', 'red')];
    expect(nextSpectateTarget(all, player, null)?.id).toBe('blue-2');
    expect(nextSpectateTarget(all, player, all[1])?.id).toBe('blue-3');
    expect(nextSpectateTarget(all, player, all[2])?.id).toBe('blue-2');
  });

  test('skips teammates who are out', () => {
    const all = [player, m('blue-2', 'blue', true), m('blue-3', 'blue'), m('red-1', 'red')];
    expect(nextSpectateTarget(all, player, null)?.id).toBe('blue-3');
    expect(nextSpectateTarget(all, player, all[2])?.id).toBe('blue-3');
  });

  test('with the squad wiped out, cycles through everyone still in', () => {
    const all = [player, m('blue-2', 'blue', true), m('red-1', 'red'), m('green-2', 'green')];
    expect(nextSpectateTarget(all, player, null)?.id).toBe('red-1');
    expect(nextSpectateTarget(all, player, all[2])?.id).toBe('green-2');
    expect(nextSpectateTarget(all, player, all[3])?.id).toBe('red-1');
  });

  test('a target who just went out hands over to the next one in', () => {
    const all = [player, m('blue-2', 'blue', true), m('blue-3', 'blue')];
    expect(nextSpectateTarget(all, player, all[1])?.id).toBe('blue-3');
  });

  test('nobody left gives null', () => {
    expect(nextSpectateTarget([player], player, null)).toBeNull();
  });
});
