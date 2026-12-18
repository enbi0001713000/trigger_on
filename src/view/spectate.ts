interface Member {
  id: string;
  team: string;
  isOut: boolean;
}

/**
 * Who to watch next after the player is out: living teammates in order, or, once the squad is wiped out,
 * everyone still in. `current` null (or out) starts from the first candidate after it.
 */
export function nextSpectateTarget<T extends Member>(all: T[], player: T, current: T | null): T | null {
  const mates = all.filter((c) => c !== player && c.team === player.team && !c.isOut);
  const pool = mates.length > 0 ? mates : all.filter((c) => c !== player && !c.isOut);
  if (pool.length === 0) return null;
  if (!current) return pool[0];
  const i = pool.indexOf(current);
  if (i >= 0) return pool[(i + 1) % pool.length];
  // The current target is gone: take the next one in after it in the full list.
  const start = all.indexOf(current);
  for (let k = 1; k <= all.length; k++) {
    const c = all[(start + k) % all.length];
    if (pool.includes(c)) return c;
  }
  return pool[0];
}
