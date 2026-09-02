/**
 * InputManager – keyboard + gamepad → KartInput.
 *
 * - Keyboard: arrows/WASD, Shift/Space = drift, E/Ctrl/X = item,
 *   R/C = rear view, Escape/P = pause.
 * - Gamepad (standard mapping): RT gas, LT brake, left stick steering,
 *   A/RB drift, X/LB item, Y rear view, Start pause. D-pad as fallback.
 * - Keyboard steering is smoothed as an analog value (ramp ~0.12 s to full deflection).
 * - useItem is edge-triggered: true only on the frame it's pressed.
 */
import type { KartInput } from './types';

const KEYS = {
  forward: ['ArrowUp', 'KeyW'],
  backward: ['ArrowDown', 'KeyS'],
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  drift: ['ShiftLeft', 'ShiftRight', 'Space'],
  item: ['KeyE', 'ControlLeft', 'KeyX'],
  lookBack: ['KeyR', 'KeyC'],
  pause: ['Escape', 'KeyP'],
} as const;

/** Keys whose default browser behavior (scrolling etc.) is suppressed. */
const PREVENT_DEFAULT = new Set<string>([
  ...KEYS.forward, ...KEYS.backward, ...KEYS.left, ...KEYS.right,
  ...KEYS.drift, ...KEYS.item, ...KEYS.lookBack,
]);

/** Standard gamepad mapping (W3C "standard") */
const GP = {
  A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9,
  DPAD_UP: 12, DPAD_DOWN: 13, DPAD_LEFT: 14, DPAD_RIGHT: 15,
  AXIS_LX: 0,
} as const;

const GAMEPAD_DEADZONE = 0.15;
/** Seconds to reach full steering deflection via keyboard */
const STEER_RAMP_UP = 0.12;
/** Seconds back to center (faster, for responsiveness) */
const STEER_RAMP_DOWN = 0.08;
/** Seconds for the throttle ramp via keyboard (small smoothing against jerkiness) */
const THROTTLE_RAMP = 0.06;

export class InputManager {
  /** Currently held keys (KeyboardEvent.code) */
  private readonly held = new Set<string>();
  /** Keys newly pressed since the last update() (applied within update()) */
  private readonly pendingPressed = new Set<string>();
  /** Keys newly pressed in the current frame */
  private readonly framePressed = new Set<string>();

  /** Gamepad state of the current and previous frame (for edges) */
  private gpButtons: boolean[] = [];
  private gpPrevButtons: boolean[] = [];
  private gpAxisSteer = 0;
  private gpThrottle = 0;
  private gpBrake = 0;
  private gpConnected = false;

  private readonly pauseHandlers = new Set<() => void>();
  private anyKeyFlank = false;
  private lastTime = 0;

  /** Smoothed axes */
  private steerValue = 0;
  private throttleValue = 0;

  /** Reused result object (filled every frame) */
  private readonly input: KartInput = {
    throttle: 0, steer: 0, drift: false, useItem: false, itemBackward: false, lookBack: false,
  };

  private readonly target: EventTarget;
  private readonly onKeyDown = (e: KeyboardEvent): void => this.handleKeyDown(e);
  private readonly onKeyUp = (e: KeyboardEvent): void => this.handleKeyUp(e);
  private readonly onBlur = (): void => this.clearAll();

  constructor(target: EventTarget = window) {
    this.target = target;
    target.addEventListener('keydown', this.onKeyDown as EventListener);
    target.addEventListener('keyup', this.onKeyUp as EventListener);
    target.addEventListener('blur', this.onBlur);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onBlur);
    }
    this.lastTime = typeof performance !== 'undefined' ? performance.now() : 0;
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /**
   * Call once per frame, before getInput()/wasPressed() are read.
   * @param dt optional frame time in seconds; measured internally if omitted.
   */
  update(dt?: number): void {
    const now = typeof performance !== 'undefined' ? performance.now() : this.lastTime + 16.67;
    let frameDt = dt ?? (now - this.lastTime) / 1000;
    this.lastTime = now;
    if (!(frameDt > 0)) frameDt = 1 / 60;
    if (frameDt > 0.1) frameDt = 0.1;

    // Apply keyboard edges
    this.framePressed.clear();
    for (const code of this.pendingPressed) this.framePressed.add(code);
    this.pendingPressed.clear();
    this.anyKeyFlank = this.framePressed.size > 0;

    this.pollGamepad();

    // Pause via gamepad start (keyboard pause is triggered directly in keydown)
    if (this.gpPressed(GP.START)) this.firePause();

    this.computeAxes(frameDt);
    this.fillInput();
  }

  /** Current input state. The object is reused every frame – copy it if needed. */
  getInput(): KartInput {
    return this.input;
  }

  /** Is the key (KeyboardEvent.code) currently held? */
  isPressed(code: string): boolean {
    return this.held.has(code);
  }

  /** Was the key newly pressed this frame (edge)? */
  wasPressed(code: string): boolean {
    return this.framePressed.has(code);
  }

  /** Was any key or gamepad button newly pressed this frame (for "press any key"). */
  get anyKeyDown(): boolean {
    return this.anyKeyFlank;
  }

  /** Is a gamepad connected and active? */
  get hasGamepad(): boolean {
    return this.gpConnected;
  }

  /** Is the gamepad button (standard index) currently held? */
  isGamepadButton(index: number): boolean {
    return this.gpButtons[index] === true;
  }

  /** Was the gamepad button newly pressed this frame? */
  wasGamepadButton(index: number): boolean {
    return this.gpPressed(index);
  }

  /** Confirm (Enter/Space/A) – edge, useful for menus. */
  get confirmPressed(): boolean {
    return this.wasPressed('Enter') || this.wasPressed('Space') || this.wasPressed('NumpadEnter') || this.gpPressed(GP.A);
  }

  /** Back (Escape/Backspace/B) – edge, useful for menus. */
  get backPressed(): boolean {
    return this.wasPressed('Escape') || this.wasPressed('Backspace') || this.gpPressed(GP.B);
  }

  /** Menu navigation as an edge: -1/0/1 horizontal or vertical. */
  get navX(): number {
    if (this.wasPressed('ArrowLeft') || this.wasPressed('KeyA') || this.gpPressed(GP.DPAD_LEFT)) return -1;
    if (this.wasPressed('ArrowRight') || this.wasPressed('KeyD') || this.gpPressed(GP.DPAD_RIGHT)) return 1;
    return 0;
  }

  get navY(): number {
    if (this.wasPressed('ArrowUp') || this.wasPressed('KeyW') || this.gpPressed(GP.DPAD_UP)) return -1;
    if (this.wasPressed('ArrowDown') || this.wasPressed('KeyS') || this.gpPressed(GP.DPAD_DOWN)) return 1;
    return 0;
  }

  /** Callback for pause (Escape/P/Start). Returns an unsubscribe function. */
  onPause(cb: () => void): () => void {
    this.pauseHandlers.add(cb);
    return () => { this.pauseHandlers.delete(cb); };
  }

  /** Release all keys (e.g. on phase change) so nothing stays "stuck". */
  clearAll(): void {
    this.held.clear();
    this.pendingPressed.clear();
    this.framePressed.clear();
    this.steerValue = 0;
    this.throttleValue = 0;
    this.fillInput();
  }

  dispose(): void {
    this.target.removeEventListener('keydown', this.onKeyDown as EventListener);
    this.target.removeEventListener('keyup', this.onKeyUp as EventListener);
    this.target.removeEventListener('blur', this.onBlur);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onBlur);
    }
    this.pauseHandlers.clear();
    this.clearAll();
  }

  // -------------------------------------------------------------------------
  // Internal
  // -------------------------------------------------------------------------

  private handleKeyDown(e: KeyboardEvent): void {
    // Don't interfere with input fields
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;

    if (PREVENT_DEFAULT.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    if (!this.held.has(e.code)) {
      this.held.add(e.code);
      this.pendingPressed.add(e.code);
    }
    if ((KEYS.pause as readonly string[]).includes(e.code)) this.firePause();
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.held.delete(e.code);
  }

  private firePause(): void {
    for (const cb of Array.from(this.pauseHandlers)) {
      try { cb(); } catch (err) { console.error('[InputManager] Pause handler error:', err); }
    }
  }

  private anyHeld(codes: readonly string[]): boolean {
    for (const c of codes) if (this.held.has(c)) return true;
    return false;
  }

  private anyFramePressed(codes: readonly string[]): boolean {
    for (const c of codes) if (this.framePressed.has(c)) return true;
    return false;
  }

  private gpPressed(index: number): boolean {
    return this.gpButtons[index] === true && this.gpPrevButtons[index] !== true;
  }

  private pollGamepad(): void {
    // Save previous state (swap arrays instead of reallocating)
    const prev = this.gpPrevButtons;
    this.gpPrevButtons = this.gpButtons;
    this.gpButtons = prev;
    this.gpButtons.length = 0;

    this.gpAxisSteer = 0;
    this.gpThrottle = 0;
    this.gpBrake = 0;
    this.gpConnected = false;

    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return;
    let pads: (Gamepad | null)[];
    try {
      pads = navigator.getGamepads();
    } catch {
      return;
    }
    let pad: Gamepad | null = null;
    for (const p of pads) {
      if (p && p.connected) { pad = p; break; }
    }
    if (!pad) return;
    this.gpConnected = true;

    for (let i = 0; i < pad.buttons.length; i++) {
      const b = pad.buttons[i];
      this.gpButtons[i] = b.pressed || b.value > 0.5;
    }
    // Edge on any newly pressed gamepad button
    for (let i = 0; i < this.gpButtons.length; i++) {
      if (this.gpButtons[i] && !this.gpPrevButtons[i]) { this.anyKeyFlank = true; break; }
    }

    const lx = applyDeadzone(pad.axes[GP.AXIS_LX] ?? 0);
    this.gpAxisSteer = lx;
    if (this.gpButtons[GP.DPAD_LEFT]) this.gpAxisSteer = -1;
    if (this.gpButtons[GP.DPAD_RIGHT]) this.gpAxisSteer = 1;

    const rt = pad.buttons[GP.RT]?.value ?? 0;
    const lt = pad.buttons[GP.LT]?.value ?? 0;
    this.gpThrottle = rt > 0.02 ? rt : this.gpButtons[GP.DPAD_UP] ? 1 : 0;
    this.gpBrake = lt > 0.02 ? lt : this.gpButtons[GP.DPAD_DOWN] ? 1 : 0;
  }

  private computeAxes(dt: number): void {
    // --- Steering ---
    let steerTarget = 0;
    if (this.anyHeld(KEYS.left)) steerTarget -= 1;
    if (this.anyHeld(KEYS.right)) steerTarget += 1;

    if (Math.abs(this.gpAxisSteer) > 0 && steerTarget === 0) {
      // Analog stick: direct, but minimally smoothed against stick noise
      this.steerValue = moveToward(this.steerValue, this.gpAxisSteer, dt / 0.03);
    } else {
      const ramp = steerTarget === 0 || Math.sign(steerTarget) !== Math.sign(this.steerValue) || Math.abs(this.steerValue) > Math.abs(steerTarget)
        ? STEER_RAMP_DOWN
        : STEER_RAMP_UP;
      this.steerValue = moveToward(this.steerValue, steerTarget, dt / ramp);
    }

    // --- Throttle/brake ---
    let throttleTarget = 0;
    if (this.anyHeld(KEYS.forward)) throttleTarget += 1;
    if (this.anyHeld(KEYS.backward)) throttleTarget -= 1;
    if (throttleTarget === 0) throttleTarget = this.gpThrottle - this.gpBrake;
    this.throttleValue = moveToward(this.throttleValue, throttleTarget, dt / THROTTLE_RAMP);
  }

  private fillInput(): void {
    const inp = this.input;
    inp.throttle = clampUnit(this.throttleValue);
    inp.steer = clampUnit(this.steerValue);
    inp.drift = this.anyHeld(KEYS.drift) || this.gpButtons[GP.A] === true || this.gpButtons[GP.RB] === true;
    inp.useItem = this.anyFramePressed(KEYS.item) || this.gpPressed(GP.X) || this.gpPressed(GP.LB);
    inp.itemBackward = this.anyHeld(KEYS.backward) || this.gpBrake > 0.5 || this.gpButtons[GP.DPAD_DOWN] === true;
    inp.lookBack = this.anyHeld(KEYS.lookBack) || this.gpButtons[GP.Y] === true;
  }
}

function applyDeadzone(v: number): number {
  const a = Math.abs(v);
  if (a < GAMEPAD_DEADZONE) return 0;
  const scaled = (a - GAMEPAD_DEADZONE) / (1 - GAMEPAD_DEADZONE);
  return Math.sign(v) * Math.min(1, scaled);
}

function moveToward(current: number, target: number, maxDelta: number): number {
  const d = target - current;
  if (Math.abs(d) <= maxDelta) return target;
  return current + Math.sign(d) * maxDelta;
}

function clampUnit(v: number): number {
  return v < -1 ? -1 : v > 1 ? 1 : v;
}
