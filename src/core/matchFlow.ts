import type { TeamId } from './types';
import type { MatchRules } from '../data/rules';

export type EndReason = 'timeUp' | 'lastTeam' | 'noTeams';

/** Team states are checked before the clock, so a wipe at the buzzer still reads as what happened. */
export function checkEnd(time: number, rules: MatchRules, aliveByTeam: Record<TeamId, number>): EndReason | null {
  const counts = Object.values(aliveByTeam).filter((n): n is number => typeof n === 'number');
  const teamsLeft = counts.filter((n) => n > 0).length;
  if (teamsLeft === 0) return 'noTeams';
  if (teamsLeft === 1) return 'lastTeam';
  if (time >= rules.timeLimit) return 'timeUp';
  return null;
}
