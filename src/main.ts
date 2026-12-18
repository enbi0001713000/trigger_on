import { startMatch, type MatchHandle } from './view/boot';
import { parseLaunchParams } from './view/params';

declare global {
  interface Window {
    /** Present with ?test=1, for automated tests. */
    __game?: { sim: MatchHandle['sim']; fps(): number; paused(): boolean };
  }
}

const params = parseLaunchParams(location.search);
const app = document.getElementById('app')!;
app.textContent = '';

const canvas = document.createElement('canvas');
canvas.id = 'game';
canvas.style.cssText = 'display:block;width:100vw;height:100vh;outline:none;';
app.appendChild(canvas);

const status = document.createElement('div');
status.textContent = '読み込み中…';
status.style.cssText =
  'position:fixed;inset:0;display:grid;place-items:center;color:#fff;font:20px sans-serif;pointer-events:none;';
app.appendChild(status);

startMatch(canvas, { seed: params.seed, autoplay: params.autoplay, timeLimit: params.timeLimit })
  .then((h) => {
    if (params.test) window.__game = { sim: h.sim, fps: h.fps, paused: h.paused };
    if (params.autoplay) {
      status.remove();
      return;
    }
    const hint = (p: boolean) => (status.style.display = p ? 'grid' : 'none');
    status.textContent = 'クリックで開始（Esc で一時停止）';
    hint(h.paused());
    h.onPauseChange(hint);
  })
  .catch((err: unknown) => {
    status.textContent = '読み込みに失敗しました';
    console.error(err);
  });
