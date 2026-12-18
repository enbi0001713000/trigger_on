import { describe, expect, test } from 'vitest';
import { coreText, feedText, handText, remainingText, resultHeading } from '../../src/view/text';

describe('screen text', () => {
  test('remaining time counts down in mm:ss, rounding up', () => {
    expect(remainingText(600, 0)).toBe('残り 10:00');
    expect(remainingText(600, 18.6)).toBe('残り 09:42');
    expect(remainingText(600, 599.2)).toBe('残り 00:01');
    expect(remainingText(600, 650)).toBe('残り 00:00');
  });

  test('core gauge, rounded up while anything is left', () => {
    expect(coreText(87, 120)).toBe('コア 87/120');
    expect(coreText(0.3, 120)).toBe('コア 1/120');
    expect(coreText(0, 100)).toBe('コア 0/100');
  });

  test('hands name the active gear', () => {
    expect(handText('right', 'blade')).toBe('右手: ブレード');
    expect(handText('left', 'shield')).toBe('左手: シールド');
    expect(handText('left', null)).toBe('左手: ―');
  });

  test('knock-out feed names who scored, or nobody', () => {
    expect(feedText('青-2', '赤部隊')).toBe('青-2 強制帰還（赤部隊に1点）');
    expect(feedText('黄-1', null)).toBe('黄-1 強制帰還');
  });

  test('result headings by end reason', () => {
    expect(resultHeading('timeUp')).toBe('試合終了（時間切れ）');
    expect(resultHeading('lastTeam')).toBe('試合終了（残り1部隊）');
    expect(resultHeading('noTeams')).toBe('試合終了（全部隊脱落）');
  });
});
