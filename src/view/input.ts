import { emptyIntent, type Hand, type Intent, type Order, type Vec3 } from '../core/types';
import { DEFAULT_SPLIT, nextSplit, type SplitCount } from '../core/split';
import type { Combatant } from '../sim/combatant';
import type { World } from '../sim/world';
import { clampPitch } from './camera';

/** Radians of turn per pixel of mouse movement. */
export const MOUSE_SENS = 0.0025;
/** Holding E/Q at least this long turns 1–4 into a direct slot choice; a shorter press cycles. */
export const SWITCH_HOLD_SEC = 0.25;
/** Pixels the mouse must travel on the open wheel before a direction counts. */
export const WHEEL_DEADZONE = 20;
/** "Focus that enemy" picks among enemies within this angle of the aim. */
export const FOCUS_CONE_DEG = 5;
const COMMAND_RAY = 300;

export type CommandChoice = 'regroup' | 'move' | 'focus' | 'free';

const SWITCH_KEY: Record<string, Hand> = { KeyE: 'right', KeyQ: 'left' };
const DIGITS: Record<string, number> = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3 };

interface SwitchHold {
  downAt: number;
  usedDigit: boolean;
}

/** Keyboard and mouse state, turned into an Intent each frame. Times are seconds on any one clock. */
export class InputState {
  private readonly keys = new Set<string>();
  private readonly buttons = new Set<0 | 2>();
  private readonly holds: Partial<Record<Hand, SwitchHold>> = {};
  private pendingSwitch: Record<Hand, number | null> = { right: null, left: null };
  private wheel: { x: number; y: number } | null = null;
  private command: CommandChoice | null = null;
  private _yaw: number;
  private _pitch: number;
  private _scopeAvailable = false;
  /** Looking through the scope (right click while a two-handed gear is ready). */
  scoped = false;
  /** Pellets per shooter volley; the mouse wheel changes it. */
  split: SplitCount = DEFAULT_SPLIT;
  /** F was pressed since the last intent: grab (or let go of) a wire. */
  private grabQueued = false;

  constructor(yaw = 0, pitch = 0) {
    this._yaw = yaw;
    this._pitch = clampPitch(pitch);
  }

  get yaw(): number {
    return this._yaw;
  }

  get pitch(): number {
    return this._pitch;
  }

  get wheelOpen(): boolean {
    return this.wheel !== null;
  }

  /** Whether right click toggles the scope (a two-handed gear is ready). Turning it off drops the scope. */
  get scopeAvailable(): boolean {
    return this._scopeAvailable;
  }

  set scopeAvailable(v: boolean) {
    this._scopeAvailable = v;
    if (!v) this.scoped = false;
  }

  /** The direction the open wheel currently points at, or null inside the dead zone. */
  get wheelSelection(): CommandChoice | null {
    if (!this.wheel) return null;
    const { x, y } = this.wheel;
    if (Math.hypot(x, y) < WHEEL_DEADZONE) return null;
    if (Math.abs(x) > Math.abs(y)) return x > 0 ? 'move' : 'free';
    return y < 0 ? 'regroup' : 'focus';
  }

  keyDown(code: string, now: number): void {
    if (this.keys.has(code)) return; // auto-repeat
    this.keys.add(code);
    const hand = SWITCH_KEY[code];
    if (hand) this.holds[hand] = { downAt: now, usedDigit: false };
    if (code in DIGITS) {
      for (const h of ['right', 'left'] as const) {
        const hold = this.holds[h];
        if (hold && now - hold.downAt >= SWITCH_HOLD_SEC) {
          this.pendingSwitch[h] = DIGITS[code];
          hold.usedDigit = true;
        }
      }
    }
    if (code === 'KeyC') this.wheel = { x: 0, y: 0 };
    if (code === 'KeyF') this.grabQueued = true;
  }

  keyUp(code: string, now: number): void {
    this.keys.delete(code);
    const hand = SWITCH_KEY[code];
    if (hand) {
      const hold = this.holds[hand];
      if (hold && !hold.usedDigit && now - hold.downAt < SWITCH_HOLD_SEC) this.pendingSwitch[hand] = -1;
      delete this.holds[hand];
    }
    if (code === 'KeyC' && this.wheel) {
      this.command = this.wheelSelection;
      this.wheel = null;
    }
  }

  mouseDown(button: 0 | 2): void {
    if (button === 2 && this._scopeAvailable) {
      this.scoped = !this.scoped;
      return;
    }
    this.buttons.add(button);
  }

  /** Wheel up (negative deltaY) splits into more pellets, wheel down into fewer. */
  scrollWheel(deltaY: number): void {
    if (deltaY === 0) return;
    this.split = nextSplit(this.split, deltaY < 0 ? 1 : -1);
  }

  mouseUp(button: 0 | 2): void {
    this.buttons.delete(button);
  }

  mouseMove(dx: number, dy: number): void {
    if (this.wheel) {
      this.wheel.x += dx;
      this.wheel.y += dy;
      return;
    }
    this._yaw += dx * MOUSE_SENS;
    this._pitch = clampPitch(this._pitch - dy * MOUSE_SENS);
  }

  /** Releases everything held (focus loss): keys, buttons, switch holds, the wheel and the scope. */
  clear(): void {
    this.keys.clear();
    this.buttons.clear();
    delete this.holds.right;
    delete this.holds.left;
    this.pendingSwitch = { right: null, left: null };
    this.wheel = null;
    this.scoped = false;
    this.grabQueued = false;
  }

  /** This frame's intent. Switch requests are handed out once. */
  toIntent(_now: number): Intent {
    const k = this.keys;
    let mx = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    let mz = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }
    const intent: Intent = {
      ...emptyIntent(),
      moveX: mx,
      moveZ: mz,
      yaw: this._yaw,
      pitch: this._pitch,
      jump: k.has('Space'),
      dash: k.has('ShiftLeft') || k.has('ShiftRight'),
      useRight: this.buttons.has(0),
      useLeft: this.buttons.has(2),
      switchRight: this.pendingSwitch.right,
      switchLeft: this.pendingSwitch.left,
      split: this.split,
      grab: this.grabQueued,
    };
    this.pendingSwitch = { right: null, left: null };
    this.grabQueued = false;
    return intent;
  }

  /** The order chosen on the wheel since the last call, once. */
  consumeCommand(): CommandChoice | null {
    const c = this.command;
    this.command = null;
    return c;
  }
}

export interface CommandContext {
  world: World;
  /** Where the aim starts (the camera) and its unit direction. */
  from: Vec3;
  dir: Vec3;
  self: Combatant;
  all: Combatant[];
}

/** Turns a wheel choice into an order for the teammates, or null when it has nothing to point at. */
export function resolveCommand(choice: CommandChoice, ctx: CommandContext): Order | null {
  if (choice === 'regroup' || choice === 'free') return { kind: choice };
  const { world, from, dir } = ctx;
  if (choice === 'move') {
    const to = { x: from.x + dir.x * COMMAND_RAY, y: from.y + dir.y * COMMAND_RAY, z: from.z + dir.z * COMMAND_RAY };
    const hit = world.raycast(from, to);
    if (!hit.hit) return null;
    return { kind: 'move', point: world.closestWalkable(hit.point) };
  }
  const cosMax = Math.cos((FOCUS_CONE_DEG * Math.PI) / 180);
  let best: Combatant | null = null;
  let bestDist = Infinity;
  for (const c of ctx.all) {
    if (c.isOut || c.team === ctx.self.team) continue;
    const ch = c.chest;
    const d = { x: ch.x - from.x, y: ch.y - from.y, z: ch.z - from.z };
    const dist = Math.hypot(d.x, d.y, d.z);
    if (dist < 1e-6 || (d.x * dir.x + d.y * dir.y + d.z * dir.z) / dist < cosMax) continue;
    if (world.raycast(from, ch).hit) continue;
    if (dist < bestDist) {
      best = c;
      bestDist = dist;
    }
  }
  return best ? { kind: 'focus', targetId: best.id } : null;
}
