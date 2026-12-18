export interface LaunchParams {
  seed: number;
  /** The player's member is driven by AI too. */
  autoplay: boolean;
  /** Seconds; undefined keeps the rules' default. */
  timeLimit: number | undefined;
  /** Expose window.__game for automated tests. */
  test: boolean;
}

/** Reads ?seed=&autoplay=1&timeLimit=&test=1. A missing or bad seed becomes a random one. */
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
  };
}
