export interface MatchRules {
  timeLimit: number;
  survivalBonus: number;
  selfBailoutCreditWindow: number;
  switchDelay: number;
  leakPerLimbPerSec: number;
  vitalProjectileMultiplier: number;
  armDurability: number;
  legDurability: number;
  oneLegSpeed: number;
  oneLegJump: number;
  noLegsSpeed: number;
}

export const DEFAULT_RULES: MatchRules = {
  timeLimit: 600,
  survivalBonus: 2,
  selfBailoutCreditWindow: 15,
  switchDelay: 0.3,
  leakPerLimbPerSec: 1,
  vitalProjectileMultiplier: 2,
  armDurability: 30,
  legDurability: 40,
  oneLegSpeed: 0.6,
  oneLegJump: 0.6,
  noLegsSpeed: 1.5 / 7,
};
