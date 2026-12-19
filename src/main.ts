import type { Difficulty } from './data/difficulty';
import { startMatch, type MatchHandle } from './view/boot';
import { parseLaunchParams } from './view/params';
import { closeScreens, setStatus, showResult, showTitle } from './view/screens';
import { browserStore, loadDifficulty, loadSquad, saveDifficulty } from './view/settings';
import { DEFAULT_BLUE } from './data/teams';
import type { Loadout } from './core/loadout';
import { TEXT } from './view/text';

declare global {
  interface Window {
    /** Present with ?test=1, for automated tests. */
    __game?: { sim: MatchHandle['sim']; fps(): number; paused(): boolean };
  }
}

const params = parseLaunchParams(location.search);
/** Retries keep a seed given in the URL; otherwise each match gets a new one. */
const fixedSeed = new URLSearchParams(location.search).has('seed');
const store = browserStore();
/** The URL's difficulty, else the last one started here, else やさしい. */
let difficulty: Difficulty = params.difficulty ?? loadDifficulty(store) ?? 'easy';
/** Blue's loadouts: the last saved squad, else the default one. */
let squad: Loadout[] = loadSquad(store) ?? DEFAULT_BLUE;

const app = document.getElementById('app')!;
app.textContent = '';
const ui = document.createElement('div');
ui.className = 'ui';
app.appendChild(ui);

let handle: MatchHandle | null = null;
let canvas: HTMLCanvasElement | null = null;

function teardown(): void {
  handle?.dispose();
  handle = null;
  canvas?.remove();
  canvas = null;
  delete window.__game;
  closeScreens(ui);
  setStatus(ui, '');
}

function title(): void {
  teardown();
  showTitle(ui, difficulty, (d) => {
    difficulty = d;
    saveDifficulty(store, d);
    play(params.seed);
  });
}

function play(seed: number): void {
  teardown();
  const c = document.createElement('canvas');
  c.className = 'game';
  c.style.cssText = 'display:block;width:100vw;height:100vh;outline:none;';
  app.insertBefore(c, ui);
  canvas = c;
  // The click that started the match lets us take the mouse now; the match starts at once if it holds.
  if (!params.autoplay) c.requestPointerLock?.()?.catch?.(() => undefined);
  setStatus(ui, TEXT.loading);

  startMatch(c, {
    seed,
    autoplay: params.autoplay,
    difficulty,
    blue: squad,
    timeLimit: params.timeLimit,
    ui,
    onEnd: (result) =>
      showResult(
        ui,
        result,
        () => play(fixedSeed ? seed : Math.floor(Math.random() * 2 ** 31)),
        () => title(),
      ),
    onQuit: () => title(),
  })
    .then((h) => {
      if (canvas !== c) {
        h.dispose(); // left for the title while loading
        return;
      }
      handle = h;
      if (!h.paused() || params.autoplay) setStatus(ui, '');
      if (params.test) window.__game = { sim: h.sim, fps: h.fps, paused: h.paused };
    })
    .catch((err: unknown) => {
      setStatus(ui, TEXT.loadFailed);
      console.error(err);
    });
}

if (params.autoplay) play(params.seed);
else title();
