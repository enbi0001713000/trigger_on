import { parseDifficulty, type Difficulty } from '../data/difficulty';
import { validateLoadout, type Loadout } from '../core/loadout';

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

/** Where blue's loadouts and the three presets are kept. */
export const SQUAD_KEY = 'rankBattle.squad';
export const PRESETS_KEY = 'rankBattle.presets';
export const PRESET_COUNT = 3;

/** Three loadouts that each follow the rules, else null. */
function parseSquad(x: unknown): Loadout[] | null {
  if (!Array.isArray(x) || x.length !== 3) return null;
  for (const l of x) if (validateLoadout(l as Loadout) !== null) return null;
  return (x as Loadout[]).map((l) => ({ right: [...l.right], left: [...l.left] }));
}

function readJson(store: Pick<Storage, 'getItem'> | null, key: string): unknown {
  try {
    const raw = store?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(store: Pick<Storage, 'setItem'> | null, key: string, value: unknown): void {
  try {
    store?.setItem(key, JSON.stringify(value));
  } catch {
    // Storage blocked: the change lasts until the page closes.
  }
}

/** Blue's saved loadouts, or null when there are none or they no longer follow the rules. Never throws. */
export function loadSquad(store: Pick<Storage, 'getItem'> | null): Loadout[] | null {
  return parseSquad(readJson(store, SQUAD_KEY));
}

export function saveSquad(store: Pick<Storage, 'setItem'> | null, squad: Loadout[]): void {
  writeJson(store, SQUAD_KEY, squad);
}

/** Always three entries; an empty or unreadable preset is null. Never throws. */
export function loadPresets(store: Pick<Storage, 'getItem'> | null): (Loadout[] | null)[] {
  const raw = readJson(store, PRESETS_KEY);
  const list = Array.isArray(raw) ? raw : [];
  return Array.from({ length: PRESET_COUNT }, (_, i) => parseSquad(list[i]));
}

export function savePreset(store: (Pick<Storage, 'getItem'> & Pick<Storage, 'setItem'>) | null, index: number, squad: Loadout[]): void {
  const list = loadPresets(store);
  if (index < 0 || index >= PRESET_COUNT) return;
  list[index] = squad;
  writeJson(store, PRESETS_KEY, list);
}
