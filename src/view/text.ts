import type { EndReason } from '../core/matchFlow';
import type { Hand, PartId } from '../core/types';
import { GEARS, type GearId } from '../data/gears';

/** Every fixed string the screens show (M1 plan, Task 15). */
export const TEXT = {
  title: '部隊ランク戦（仮）',
  start: '試合開始',
  training: '訓練場',
  loadout: '装備編集',
  loadoutNote: 'AIの仲間はワイヤーを使いません。各メンバーに1つ以上、同じ手に同じギアは1つまで。',
  right: '右手',
  left: '左手',
  save: '決定',
  back: '戻る',
  presetSave: '保存',
  presetLoad: '読み込み',
  presetEmpty: '（空）',
  resumeTraining: '続ける',
  cloaked: '透明化中',
  wirePending: 'ワイヤー: 1点目',
  wireRefused: 'ワイヤーを張れません',
  pick: 'ギアを選ぶ',
  difficulty: '難易度',
  controls: 'WASD 移動 / Space ジャンプ / Shift ダッシュ / 左クリック 右手 / 右クリック 左手 / E・Q 切り替え / ホイール 弾の分割 / F ワイヤーにつかまる / C 指示 / Esc 一時停止',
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

export function handText(hand: Hand, gear: GearId | null, split?: number, daggers?: number, charge?: number, throwing?: boolean): string {
  const count = gear && split && GEARS[gear].kind === 'shooter' ? ` ×${split}` : '';
  const left = gear === 'throwDagger' && daggers !== undefined ? ` 残り${daggers}` : '';
  const charging = gear && GEARS[gear].chargeSec > 0 && charge ? ` 溜め ${Math.round(charge * 100)}%` : '';
  const armed = gear === 'throwDagger' && throwing ? ' 投げ' : '';
  return `${hand === 'right' ? '右手' : '左手'}: ${gear ? GEARS[gear].name : '―'}${count}${left}${charging}${armed}`;
}

const PART_LABEL: Record<PartId, string> = { head: '頭', torso: '胴', armL: '左腕', armR: '右腕', legL: '左脚', legR: '右脚' };

/** The training ground's line for the player's latest hit. */
export function hitText(name: string, part: PartId, damage: number, out = false): string {
  return `最後の命中: ${name} ${PART_LABEL[part]} ${out ? '強制帰還' : Math.round(damage)}`;
}

export function feedText(memberName: string, creditedTeamName: string | null): string {
  return creditedTeamName ? `${memberName} 強制帰還（${creditedTeamName}に1点）` : `${memberName} 強制帰還`;
}

export function resultHeading(reason: EndReason): string {
  return { timeUp: '試合終了（時間切れ）', lastTeam: '試合終了（残り1部隊）', noTeams: '試合終了（全部隊脱落）' }[reason];
}

/** One line per gear for the loadout screen (parent spec §7.3). */
export const GEAR_BLURB: Record<GearId, string> = {
  blade: '標準の剣。攻防のバランス型。致命',
  lance: '間合いが長い突き。突いた後は少し遅くなる。致命',
  throwDagger: '短く押すと斬る。長押しで投げる（2本、3秒で戻る）',
  straightShot: '速く真っすぐ飛ぶ基本弾',
  homingShot: '狙った相手を追う。遅く威力低め',
  arcShot: '山なりに飛び、遮蔽物の裏を狙える',
  blastShot: '着弾で爆発する範囲攻撃。シールドに強い',
  sniperRifle: '威力・弾速・連射のバランス型。致命',
  fastSniper: '弾速が非常に速いが威力は低め',
  heavySniper: '溜め撃ち。威力が高くシールドを貫く。致命',
  shield: '前方に防壁を張る。受けたダメージ分ゲージを消費',
  jumpPad: '足場を置いて大跳躍。仲間も使える',
  wire: '2点間に張って、足場・移動経路にする（AIの仲間は使いません）',
  cloak: '目視で見えにくくなる。消費が大きく、攻撃すると解ける',
};
