/** How many pellets a shooter's volley is split into (mouse wheel, shared by both hands). */
export type SplitCount = 1 | 2 | 4 | 8;
export const SPLITS: readonly SplitCount[] = [1, 2, 4, 8];
export const DEFAULT_SPLIT: SplitCount = 4;

/** Each pellet's damage: the volley total shared out, with a 1.2× bonus for a single pellet. */
export function pelletDamage(total: number, n: SplitCount): number {
  return n === 1 ? total * 1.2 : total / n;
}

/** [yaw, pitch] offsets in radians from the aim for each pellet; `spread` is in radians. */
export function splitPattern(n: SplitCount, spread: number): [number, number][] {
  const s = spread;
  if (n === 1) return [[0, 0]];
  if (n === 2) return [[s / 2, 0], [-s / 2, 0]];
  if (n === 4) return [[s, 0], [-s, 0], [0, s], [0, -s]];
  return Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    return [2 * s * Math.cos(a), 2 * s * Math.sin(a)] as [number, number];
  });
}

/** A blast pellet's radius: smaller pellets make smaller blasts. */
export function blastRadiusFor(r: number, n: SplitCount): number {
  return r * Math.sqrt(1 / n);
}

/** One wheel step: +1 toward more pellets, -1 toward fewer; stops at 1 and 8. */
export function nextSplit(n: SplitCount, step: 1 | -1): SplitCount {
  const i = SPLITS.indexOf(n);
  return SPLITS[Math.max(0, Math.min(SPLITS.length - 1, i + step))];
}
