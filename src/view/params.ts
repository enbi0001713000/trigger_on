import { parseDifficulty, type Difficulty } from '../data/difficulty';

export interface LaunchParams {
  seed: number;
  /** The player's member is driven by AI too. */
  autoplay: boolean;
  /** Seconds; undefined keeps the rules' default. */
  timeLimit: number | undefined;
  /** Expose window.__game for automated tests. */
  test: boolean;
  /** ?difficulty=easy|normal|hard, overriding the remembered choice; null when absent or unknown. */
  difficulty: Difficulty | null;
}

/** Reads ?seed=&autoplay=1&timeLimit=&test=1&difficulty=. A missing or bad seed becomes a random one. */
export function parseLaunchParams(search: string, random: () => number = Math.random): LaunchParams {
  const q = new URLSearchParams(search);
  const seedRaw = Number(q.get('seed') ?? NaN);
  const seed = q.has('seed') && Number.isInteger(seedRaw) ? seedRaw : Math.floor(random() * 2 ** 31);
  const limitRaw = Number(q.get('timeLimit') ?? NaN);
  return {
    seed,
    autoplay: q.get('autoplay') === '1',
    timeLimit: Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : undefined,
    test: q.get('test') === '1',
    difficulty: parseDifficulty(q.get('difficulty')),
  };
}
