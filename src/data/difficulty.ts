import type { AiSkill } from '../sim/ai/perception';

export type Difficulty = 'easy' | 'normal' | 'hard';

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard'];

export const DIFFICULTY_LABEL: Record<Difficulty, string> = { easy: 'やさしい', normal: 'ふつう', hard: 'つよい' };

const SHARED = { thinkHz: 10, hearRange: 80, memorySec: 10 };

/** Per-difficulty AI tables (design: playtest1-tuning §4.1). hard is M1's AI unchanged. */
export const AI_SKILLS: Record<Difficulty, AiSkill> = {
  easy: { ...SHARED, aimErrorDeg: 9, aimSettleFloor: 0.8, reactionSec: 0.9, spotSec: 0.8, fovDeg: 90, viewDistance: 90, maxOnPlayer: 1 },
  normal: { ...SHARED, aimErrorDeg: 6, aimSettleFloor: 0.6, reactionSec: 0.6, spotSec: 0.4, fovDeg: 110, viewDistance: 120, maxOnPlayer: 2 },
  hard: { ...SHARED, aimErrorDeg: 4, aimSettleFloor: 0.35, reactionSec: 0.35, spotSec: 0, fovDeg: 120, viewDistance: 150, maxOnPlayer: Infinity },
};

/** 'easy' | 'normal' | 'hard' exactly; anything else is null. */
export function parseDifficulty(s: string | null | undefined): Difficulty | null {
  return DIFFICULTIES.find((d) => d === s) ?? null;
}
