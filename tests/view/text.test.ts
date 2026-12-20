import { describe, expect, test } from 'vitest';
import { coreText, feedText, handText, hitText, remainingText, resultHeading, TEXT } from '../../src/view/text';

describe('screen text', () => {
  test("the title's controls line names the mouse wheel (splitting) and F (wire grab)", () => {
    expect(TEXT.controls).toContain('ホイール 弾の分割');
    expect(TEXT.controls).toContain('F ワイヤー');
  });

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
    expect(handText('right', 'straightShot', 8)).toBe('右手: 直進弾 ×8');
    expect(handText('right', 'blade', 8)).toBe('右手: ブレード');
    expect(handText('right', 'throwDagger', 4, 2)).toBe('右手: スローダガー 残り2');
    expect(handText('right', 'heavySniper', 4, 2, 0.7)).toBe('右手: 重狙撃銃 溜め 70%');
    expect(handText('right', 'heavySniper', 4, 2, 0)).toBe('右手: 重狙撃銃');
  });

  test('an armed dagger throw adds 投げ to the hand; nothing else does', () => {
    expect(handText('right', 'throwDagger', undefined, 2, undefined, true)).toBe('右手: スローダガー 残り2 投げ');
    expect(handText('right', 'throwDagger', undefined, 2, undefined, false)).toBe('右手: スローダガー 残り2');
    expect(handText('right', 'throwDagger', undefined, 2)).toBe('右手: スローダガー 残り2');
    expect(handText('left', 'blade', undefined, 2, undefined, true)).toBe('左手: ブレード');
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

  test('training last-hit line: who, which part, how much', () => {
    expect(hitText('標的1', 'torso', 30)).toBe('最後の命中: 標的1 胴 30');
    expect(hitText('標的3', 'head', 38.4)).toBe('最後の命中: 標的3 頭 38');
    expect(hitText('標的2', 'armL', 8)).toBe('最後の命中: 標的2 左腕 8');
    expect(hitText('標的2', 'legR', 4)).toBe('最後の命中: 標的2 右脚 4');
    expect(hitText('標的4', 'head', 0, true)).toBe('最後の命中: 標的4 頭 強制帰還');
  });
});
