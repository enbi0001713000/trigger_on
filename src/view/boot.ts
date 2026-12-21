import type { Difficulty } from '../data/difficulty';
import { Engine } from '@babylonjs/core/Engines/engine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { twoHandedActive } from '../core/loadout';
import { DEFAULT_RULES } from '../data/rules';
import { squadTeams } from '../data/teams';
import { trainingTeams } from '../data/training';
import type { Loadout } from '../core/loadout';
import type { Combatant } from '../sim/combatant';
import { MatchSim, type MatchResult } from '../sim/match';
import { AvatarView } from './avatarView';
import { ShoulderCamera } from './camera';
import { loadBrowserDeps } from './deps.browser';
import { EffectsView } from './effectsView';
import { Hud } from './hud';
import { InputState, resolveCommand } from './input';
import { closeScreens, setStatus, showPause } from './screens';
import { nextSpectateTarget } from './spectate';
import { TEXT } from './text';
import { addStreets, applyToonStyle } from './toon';

/** The member the player controls (or watches, in autoplay). */
export const PLAYER_ID = 'blue-1';

/** Camera distances (m) over which the watched figure fades in. */
const FADE_NEAR = 0.6;
const FADE_FAR = 1.8;

export interface MatchOptions {
  seed: number;
  autoplay: boolean;
  /** Enemy squads' AI strength. */
  difficulty: Difficulty;
  /** The player's squad loadouts (青-1..3). */
  blue: Loadout[];
  timeLimit?: number;
  /** Overlay for the HUD and the pause screen. Without it the match runs bare (no HUD). */
  ui?: HTMLElement;
  /** Called once when the match ends. */
  onEnd?: (result: MatchResult) => void;
  /** 「タイトルへ」 on the pause screen. */
  onQuit?: () => void;
  /** 'training': the training ground with 青-1 (blue[0]) alone. Default 'match'. */
  mode?: 'match' | 'training';
  /** Training: 「装備編集」 on the pause screen. */
  onLoadout?: () => void;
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
  const training = opts.mode === 'training';
  const sim = await MatchSim.create(scene, deps, {
    seed: opts.seed,
    teams: training ? trainingTeams(opts.blue[0]) : squadTeams(opts.blue),
    playerMemberId: PLAYER_ID,
    playerAi: opts.autoplay && !training,
    difficulty: opts.difficulty,
    rules,
    mode: opts.mode ?? 'match',
  });

  applyToonStyle(scene, training ? sim.statics.visuals : [...sim.statics.visuals, ...addStreets(scene, sim.statics.halfSize)]);
  const avatars = new Map(sim.combatants.map((c) => [c, new AvatarView(scene, c, () => sim.time, (h) => sim.combat.throwArmed(c, h, sim.time))] as const));
  const effects = new EffectsView(scene, sim);
  const camera = new ShoulderCamera(scene, sim.world);
  const player = sim.player()!;
  const ui = opts.ui ?? null;
  const hud = ui ? new Hud(ui, sim, { training }) : null;

  const input = opts.autoplay && !training ? null : new InputState(player.yaw, player.pitch);
  const teammates = sim.combatants.filter((c) => c.team === player.team && c !== player);
  const locked = () => document.pointerLockElement === canvas;
  const clock = () => performance.now() / 1000;

  // --- Pause -------------------------------------------------------------------------------
  // A played match waits for a click unless the title's click already locked the pointer.
  let paused = !!input && !locked();
  /** Paused only until the first click on the game (no pause screen). */
  let waitingForClick = paused;
  let disposed = false;
  const pauseListeners: ((p: boolean) => void)[] = [];
  const setPaused = (p: boolean): void => {
    if (p === paused || disposed) return;
    paused = p;
    if (!p && ui) closeScreens(ui);
    for (const fn of pauseListeners) fn(p);
  };
  const resume = (): void => {
    waitingForClick = false;
    if (ui) setStatus(ui, '');
    if (input && !locked()) canvas.requestPointerLock?.()?.catch?.(() => undefined);
    setPaused(false);
  };
  /** Focus or pointer lock lost: drop held input and stop the clock, with the pause screen once playing. */
  const suspend = (): void => {
    input?.clear();
    // Give the cursor back so the pause screen can be clicked (a blur does not always release the lock).
    if (locked()) document.exitPointerLock();
    if (sim.result || disposed || paused) return;
    setPaused(true);
    if (ui && !waitingForClick) showPause(ui, resume, () => opts.onQuit?.(), training ? () => opts.onLoadout?.() : undefined);
  };
  if (ui && waitingForClick) setStatus(ui, TEXT.clickToPlay);

  // --- Orders and spectating ---------------------------------------------------------------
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

  let watched: Combatant | null = null;
  let faded: AvatarView | null = null;
  let showFps = false;

  const views = {
    update(): void {
      for (const a of avatars.values()) a.update();
      effects.update();
      let target = player;
      const spectating = player.isOut;
      effects.updateAim(spectating || paused ? null : player);
      if (spectating) {
        if (!watched || watched.isOut) watched = nextSpectateTarget(sim.combatants, player, watched);
        target = watched ?? player;
        camera.spectate(target);
      } else {
        camera.follow(player, input?.scoped ?? false);
      }
      // See through the watched figure when the camera is pulled in close behind it.
      const av = avatars.get(target)!;
      if (faded && faded !== av) faded.setOpacity(1);
      av.setOpacity((camera.distance - FADE_NEAR) / (FADE_FAR - FADE_NEAR));
      faded = av;
      for (const a of avatars.values()) a.setCloakView(a === av);

      if (hud) {
        hud.setFocus(target, spectating);
        hud.setScoped(!spectating && (input?.scoped ?? false));
        hud.showWheel(!spectating && (input?.wheelOpen ?? false), input?.wheelSelection ?? null);
        hud.setFps(showFps ? engine.getFps() : null);
        hud.update();
      }
    },
  };

  sim.on((ev) => {
    if (ev.type === 'respawn') {
      // Training: a dummy came back as a fresh combatant; give it a fresh figure.
      const old = avatars.get(ev.old);
      if (old === faded) faded = null;
      old?.dispose();
      avatars.delete(ev.old);
      avatars.set(ev.fresh, new AvatarView(scene, ev.fresh, () => sim.time, (h) => sim.combat.throwArmed(ev.fresh, h, sim.time)));
      if (watched === ev.old) watched = ev.fresh;
      return;
    }
    if (ev.type !== 'end') return;
    input?.clear();
    if (locked()) document.exitPointerLock();
    opts.onEnd?.(ev.result);
  });

  views.update();
  engine.runRenderLoop(() => {
    if (input && !paused) {
      input.scopeAvailable = !player.isOut && twoHandedActive(player.hands, player.body, sim.time) !== null;
      const intent = input.toIntent(clock());
      // Attacks aim at what the crosshair is on: the sim needs where the crosshair's line starts.
      intent.viewOffset = camera.viewOffset(player, intent.yaw, intent.pitch, input.scoped);
      sim.setPlayerIntent(intent);
      issueCommand();
    }
    if (!paused) sim.stepper.advance(engine.getDeltaTime() / 1000);
    views.update();
    scene.render();
  });

  // --- Events ------------------------------------------------------------------------------
  const listeners: [EventTarget, string, EventListener][] = [];
  const listen = <E extends Event>(t: EventTarget, type: string, fn: (e: E) => void): void => {
    t.addEventListener(type, fn as EventListener);
    listeners.push([t, type, fn as EventListener]);
  };
  listen(window, 'resize', () => engine.resize());
  listen(window, 'blur', suspend);
  listen<KeyboardEvent>(window, 'keydown', (e) => {
    if (e.code === 'F3') {
      e.preventDefault();
      showFps = !showFps;
      return;
    }
    if (e.code === 'Tab') {
      e.preventDefault();
      if (player.isOut && !paused) watched = nextSpectateTarget(sim.combatants, player, watched);
      return;
    }
    if (!input || paused) return;
    input.keyDown(e.code, clock());
    if (e.code === 'Space') e.preventDefault();
  });
  if (input) {
    listen(canvas, 'click', () => {
      if (waitingForClick || !locked()) resume();
    });
    listen(document, 'pointerlockchange', () => {
      if (!locked()) suspend();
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
    listen<WheelEvent>(canvas, 'wheel', (e) => {
      e.preventDefault();
      if (!paused) input.scrollWheel(e.deltaY);
    });
  }

  return {
    sim,
    input,
    pause: () => suspend(),
    resume,
    paused: () => paused,
    fps: () => engine.getFps(),
    onPauseChange: (fn) => void pauseListeners.push(fn),
    dispose(): void {
      disposed = true;
      engine.stopRenderLoop();
      for (const [t, type, fn] of listeners) t.removeEventListener(type, fn);
      if (locked()) document.exitPointerLock();
      hud?.dispose();
      if (ui) {
        closeScreens(ui);
        setStatus(ui, '');
      }
      for (const a of avatars.values()) a.dispose();
      sim.dispose(); // navmesh, physics characters and the scene
      engine.dispose();
    },
  };
}
