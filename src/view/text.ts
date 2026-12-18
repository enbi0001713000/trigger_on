import type { EndReason } from '../core/matchFlow';
import type { Hand } from '../core/types';
import { GEARS, type GearId } from '../data/gears';

/** Every fixed string the screens show (M1 plan, Task 15). */
export const TEXT = {
  title: '部隊ランク戦（仮）',
  start: '試合開始',
  difficulty: '難易度',
  controls: 'WASD 移動 / Space ジャンプ / Shift ダッシュ / 左クリック 右手 / 右クリック 左手 / E・Q 切り替え / C 指示 / Esc 一時停止',
  clickToPlay: 'クリックで開始（Esc で一時停止）',
  loading: '読み込み中…',
  loadFailed: '読み込みに失敗しました',
  pause: '一時停止',
  resume: '再開',
  toTitle: 'タイトルへ',
  retry: 'もう一度',
  out: '脱落',
  spectating: '強制帰還しました ― 観戦中（Tabで切り替え）',
  wheel: { regroup: '集合', move: 'ここへ移動', focus: 'あの敵を狙え', free: '自由行動' },
  resultColumns: ['部隊', '撃破', '生存', '合計'],
} as const;

const two = (n: number) => String(n).padStart(2, '0');

export function remainingText(timeLimit: number, time: number): string {
  const left = Math.max(0, Math.ceil(timeLimit - time - 1e-9));
  return `残り ${two(Math.floor(left / 60))}:${two(left % 60)}`;
}

export function coreText(gauge: number, max: number): string {
  return `コア ${Math.max(0, Math.ceil(gauge - 1e-9))}/${max}`;
}

export function handText(hand: Hand, gear: GearId | null): string {
  return `${hand === 'right' ? '右手' : '左手'}: ${gear ? GEARS[gear].name : '―'}`;
}

export function feedText(memberName: string, creditedTeamName: string | null): string {
  return creditedTeamName ? `${memberName} 強制帰還（${creditedTeamName}に1点）` : `${memberName} 強制帰還`;
}

export function resultHeading(reason: EndReason): string {
  return { timeUp: '試合終了（時間切れ）', lastTeam: '試合終了（残り1部隊）', noTeams: '試合終了（全部隊脱落）' }[reason];
}
