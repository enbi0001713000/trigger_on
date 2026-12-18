import { parseDifficulty, type Difficulty } from '../data/difficulty';

/** Where the last started difficulty is kept in the browser. */
export const DIFFICULTY_KEY = 'rankBattle.difficulty';

/** The remembered difficulty, or null when there is none or the store cannot be read. Never throws. */
export function loadDifficulty(store: Pick<Storage, 'getItem'> | null): Difficulty | null {
  try {
    return parseDifficulty(store?.getItem(DIFFICULTY_KEY));
  } catch {
    return null;
  }
}

/** Remembers the difficulty if the store allows it. Never throws. */
export function saveDifficulty(store: Pick<Storage, 'setItem'> | null, d: Difficulty): void {
  try {
    store?.setItem(DIFFICULTY_KEY, d);
  } catch {
    // Storage blocked (a sandboxed frame or a privacy mode): the choice is simply not remembered.
  }
}

/** The page's localStorage, or null where reading it throws. */
export function browserStore(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
