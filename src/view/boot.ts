import { Engine } from '@babylonjs/core/Engines/engine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { DEFAULT_RULES } from '../data/rules';
import { M1_TEAMS } from '../data/teams';
import { MatchSim } from '../sim/match';
import { AvatarView } from './avatarView';
import { ShoulderCamera } from './camera';
import { loadBrowserDeps } from './deps.browser';
import { EffectsView } from './effectsView';
import { addStreets, applyToonStyle } from './toon';

/** The member the player controls (or watches, in autoplay). */
export const PLAYER_ID = 'blue-1';

/** Camera distances (m) over which the player's own figure fades in. */
const FADE_NEAR = 0.6;
const FADE_FAR = 1.8;

export interface MatchOptions {
  seed: number;
  autoplay: boolean;
  timeLimit?: number;
}

export interface MatchHandle {
  sim: MatchSim;
  pause(): void;
  resume(): void;
  dispose(): void;
  fps(): number;
  paused(): boolean;
}

export async function startMatch(canvas: HTMLCanvasElement, opts: MatchOptions): Promise<MatchHandle> {
  const engine = new Engine(canvas, true, { stencil: true }, true);
  const scene = new Scene(engine);
  scene.skipPointerMovePicking = true;

  const deps = await loadBrowserDeps();
  const rules = opts.timeLimit ? { ...DEFAULT_RULES, timeLimit: opts.timeLimit } : DEFAULT_RULES;
  const sim = await MatchSim.create(scene, deps, {
    seed: opts.seed,
    teams: M1_TEAMS,
    playerMemberId: PLAYER_ID,
    playerAi: opts.autoplay,
    rules,
  });

  applyToonStyle(scene, [...sim.statics.visuals, ...addStreets(scene, sim.statics.halfSize)]);
  const avatars = sim.combatants.map((c) => new AvatarView(scene, c, () => sim.time));
  const effects = new EffectsView(scene, sim);
  const camera = new ShoulderCamera(scene, sim.world);
  const player = sim.player()!;
  const playerAvatar = avatars[sim.combatants.indexOf(player)];

  const views = {
    update(): void {
      for (const a of avatars) a.update();
      effects.update();
      camera.follow(player, false);
      // See through the member when the camera is pulled in close behind (a wall or cover at the back).
      playerAvatar.setOpacity((camera.distance - FADE_NEAR) / (FADE_FAR - FADE_NEAR));
    },
  };

  let paused = false;
  views.update();
  engine.runRenderLoop(() => {
    if (!paused) sim.stepper.advance(engine.getDeltaTime() / 1000);
    views.update();
    scene.render();
  });
  const onResize = () => engine.resize();
  window.addEventListener('resize', onResize);

  return {
    sim,
    pause: () => void (paused = true),
    resume: () => void (paused = false),
    paused: () => paused,
    fps: () => engine.getFps(),
    dispose(): void {
      engine.stopRenderLoop();
      window.removeEventListener('resize', onResize);
      for (const a of avatars) a.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}
