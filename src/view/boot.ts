import { Engine } from '@babylonjs/core/Engines/engine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { twoHandedActive } from '../core/loadout';
import { DEFAULT_RULES } from '../data/rules';
import { M1_TEAMS } from '../data/teams';
import { MatchSim } from '../sim/match';
import { AvatarView } from './avatarView';
import { ShoulderCamera } from './camera';
import { loadBrowserDeps } from './deps.browser';
import { EffectsView } from './effectsView';
import { InputState, resolveCommand } from './input';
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
  /** null in autoplay. */
  input: InputState | null;
  pause(): void;
  resume(): void;
  dispose(): void;
  fps(): number;
  paused(): boolean;
  onPauseChange(fn: (paused: boolean) => void): void;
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

  const input = opts.autoplay ? null : new InputState(player.yaw, player.pitch);
  const teammates = sim.combatants.filter((c) => c.team === player.team && c !== player);

  const issueCommand = (): void => {
    const choice = input?.consumeCommand();
    if (!choice || player.isOut) return;
    const cam = camera.camera;
    const d = cam.getDirection(Vector3.Forward());
    const order = resolveCommand(choice, {
      world: sim.world,
      from: { x: cam.position.x, y: cam.position.y, z: cam.position.z },
      dir: { x: d.x, y: d.y, z: d.z },
      self: player,
      all: sim.combatants,
    });
    if (order) for (const t of teammates) sim.setOrder(t.id, order);
  };

  const views = {
    update(): void {
      for (const a of avatars) a.update();
      effects.update();
      const scoped = input?.scoped ?? false;
      camera.follow(player, scoped);
      // See through the member when the camera is pulled in close behind (a wall or cover at the back).
      playerAvatar.setOpacity((camera.distance - FADE_NEAR) / (FADE_FAR - FADE_NEAR));
    },
  };

  // Autoplay runs at once; a played match waits for the first click (pointer lock).
  let paused = !opts.autoplay;
  const pauseListeners: ((p: boolean) => void)[] = [];
  const setPaused = (p: boolean): void => {
    if (p === paused) return;
    paused = p;
    for (const fn of pauseListeners) fn(p);
  };
  const clock = () => performance.now() / 1000;

  views.update();
  engine.runRenderLoop(() => {
    if (input && !paused) {
      input.scopeAvailable = !player.isOut && twoHandedActive(player.hands, player.body, sim.time) !== null;
      sim.setPlayerIntent(input.toIntent(clock()));
      issueCommand();
    }
    if (!paused) sim.stepper.advance(engine.getDeltaTime() / 1000);
    views.update();
    scene.render();
  });

  const listeners: [EventTarget, string, EventListener][] = [];
  const listen = <E extends Event>(t: EventTarget, type: string, fn: (e: E) => void): void => {
    t.addEventListener(type, fn as EventListener);
    listeners.push([t, type, fn as EventListener]);
  };
  listen(window, 'resize', () => engine.resize());
  if (input) {
    const locked = () => document.pointerLockElement === canvas;
    const suspend = (): void => {
      input.clear();
      setPaused(true);
    };
    listen(canvas, 'click', () => {
      if (!locked()) canvas.requestPointerLock?.()?.catch?.(() => undefined);
      setPaused(false);
    });
    listen(document, 'pointerlockchange', () => {
      if (!locked()) suspend();
    });
    listen(window, 'blur', suspend);
    listen<KeyboardEvent>(window, 'keydown', (e) => {
      if (paused) return;
      input.keyDown(e.code, clock());
      if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
    });
    listen<KeyboardEvent>(window, 'keyup', (e) => input.keyUp(e.code, clock()));
    listen<MouseEvent>(window, 'mousemove', (e) => {
      if (!paused && locked()) input.mouseMove(e.movementX, e.movementY);
    });
    listen<MouseEvent>(canvas, 'mousedown', (e) => {
      if (!paused && (e.button === 0 || e.button === 2)) input.mouseDown(e.button);
    });
    listen<MouseEvent>(window, 'mouseup', (e) => {
      if (e.button === 0 || e.button === 2) input.mouseUp(e.button);
    });
    listen<MouseEvent>(canvas, 'contextmenu', (e) => e.preventDefault());
  }

  return {
    sim,
    input,
    pause: () => setPaused(true),
    resume: () => setPaused(false),
    paused: () => paused,
    fps: () => engine.getFps(),
    onPauseChange: (fn) => void pauseListeners.push(fn),
    dispose(): void {
      engine.stopRenderLoop();
      for (const [t, type, fn] of listeners) t.removeEventListener(type, fn);
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      for (const a of avatars) a.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}
