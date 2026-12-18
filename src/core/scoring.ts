import type { TeamId } from './types';
import type { MatchRules } from '../data/rules';

export interface ScoreRow {
  team: TeamId;
  kills: number;
  survival: number;
  total: number;
}

export class ScoreBook {
  private readonly order: TeamId[];
  private readonly rows = new Map<TeamId, ScoreRow>();
  private readonly lastDamage = new Map<string, { team: TeamId; time: number }>();

  constructor(teams: TeamId[], private readonly rules: MatchRules) {
    this.order = [...teams];
    for (const team of teams) this.rows.set(team, { team, kills: 0, survival: 0, total: 0 });
  }

  /** Remembers the last enemy team that damaged this victim. Damage from the victim's own team is ignored. */
  recordDamage(victimId: string, victimTeam: TeamId, attackerTeam: TeamId, time: number): void {
    if (attackerTeam === victimTeam) return;
    this.lastDamage.set(victimId, { team: attackerTeam, time });
  }

  /** Credits one point to the last damaging team and returns it, or null when nobody earns the point. */
  recordOut(victimId: string, _victimTeam: TeamId, cause: 'gauge' | 'vital' | 'self', time: number): TeamId | null {
    const last = this.lastDamage.get(victimId);
    this.lastDamage.delete(victimId);
    if (!last) return null;
    if (cause === 'self' && time - last.time > this.rules.selfBailoutCreditWindow) return null;
    const row = this.rows.get(last.team);
    if (!row) return null;
    row.kills += 1;
    row.total += 1;
    return last.team;
  }

  /** Survival bonus goes to the only team with combatants left, if exactly one. */
  awardSurvival(teamsWithCombatants: TeamId[]): TeamId | null {
    if (teamsWithCombatants.length !== 1) return null;
    const row = this.rows.get(teamsWithCombatants[0]);
    if (!row) return null;
    row.survival += this.rules.survivalBonus;
    row.total += this.rules.survivalBonus;
    return row.team;
  }

  /** Total descending; ties keep the constructor's order. */
  table(): ScoreRow[] {
    return this.order
      .map((t) => ({ ...this.rows.get(t)! }))
      .sort((a, b) => b.total - a.total);
  }
}
