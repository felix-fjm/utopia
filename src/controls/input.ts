import { Flight } from './flight';

export interface InputHooks {
  onActivity(): void;
  onKey?(key: string): void;
  onWheel?(delta: number): void;
  /** short tap on the look side (no drag) */
  onTap?(): void;
}

/**
 * Two-thumb multi-touch: every pointer is tracked by pointerId so the left joystick (translation)
 * and the right look area (yaw/pitch) work at the same time. Mouse/keyboard are a secondary path.
 */
export class InputController {
  private joyId: number | null = null;
  private lookId: number | null = null;
  private tapStart = { x: 0, y: 0, t: 0, moved: 0 };
  private joyCenter = { x: 0, y: 0 };
  private lookLast = { x: 0, y: 0 };
  private radius = 60;
  private keys = new Set<string>();
  private touchActive = false;
  joyVec = { x: 0, y: 0 };
  /** response curve exponent: higher = finer control at small deflection (Challenge+ uses 2.3) */
  expo = 1.35;
  /**
   * Desktop flight (MacBook edition): W A S D are the 360° stick – holding builds up throttle
   * (Shift = fine), releasing brakes; the arrow keys turn the view (with a little acceleration).
   */
  desk = false;
  throttle = 0;
  private deskDir = { x: 0, y: 1 };
  private lookVel = { x: 0, y: 0 };
  deadzone = 0.08;
  /** UI-held buttons */
  holdUp = false; holdDown = false; holdBoost = false;

  constructor(
    private surface: HTMLElement,
    private joyBase: HTMLElement,
    private joyKnob: HTMLElement,
    private lookRing: HTMLElement,
    private flight: Flight,
    private hooks: InputHooks,
  ) {
    surface.addEventListener('pointerdown', this.down, { passive: false });
    window.addEventListener('pointermove', this.move, { passive: false });
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointercancel', this.up);
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      this.keys.add(e.code);
      hooks.onKey?.(e.code);
      hooks.onActivity();
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    surface.addEventListener('wheel', (e) => { e.preventDefault(); hooks.onWheel?.(e.deltaY); }, { passive: false });
    // block iOS page gestures (pinch zoom, double-tap zoom, rubber banding)
    for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
    document.addEventListener('touchmove', (e) => { if (!(e.target as HTMLElement).closest?.('.scroll-ok')) e.preventDefault(); }, { passive: false });
    document.addEventListener('dblclick', (e) => e.preventDefault());
    this.layout();
    window.addEventListener('resize', () => this.layout());
  }

  layout() {
    const r = this.joyBase.getBoundingClientRect();
    this.radius = r.width * 0.42 || 60;
    this.home();
  }

  private home() {
    const r = this.joyBase.getBoundingClientRect();
    this.joyBase.style.transform = '';
    this.joyCenter = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  private down = (e: PointerEvent) => {
    e.preventDefault();
    this.hooks.onActivity();
    const leftSide = e.clientX < window.innerWidth * 0.5;
    if (e.pointerType === 'mouse') {
      if (this.lookId === null) { this.lookId = e.pointerId; this.lookLast = { x: e.clientX, y: e.clientY }; this.tapStart = { x: e.clientX, y: e.clientY, t: e.timeStamp, moved: 0 }; }
      return;
    }
    this.touchActive = true;
    if (leftSide && this.joyId === null) {
      this.joyId = e.pointerId;
      // dynamic origin: if the thumb lands away from the joystick, the joystick comes to the thumb
      const dx = e.clientX - this.joyCenter.x, dy = e.clientY - this.joyCenter.y;
      if (Math.hypot(dx, dy) > this.radius * 1.4) {
        const r = this.joyBase.getBoundingClientRect();
        const bx = r.left + r.width / 2, by = r.top + r.height / 2;
        this.joyBase.style.transform = `translate(${e.clientX - bx}px, ${e.clientY - by}px)`;
        this.joyCenter = { x: e.clientX, y: e.clientY };
      }
      this.joyBase.classList.add('active');
      this.updateJoy(e.clientX, e.clientY);
    } else if (!leftSide && this.lookId === null) {
      this.lookId = e.pointerId;
      this.lookLast = { x: e.clientX, y: e.clientY };
      this.tapStart = { x: e.clientX, y: e.clientY, t: e.timeStamp, moved: 0 };
      this.lookRing.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      this.lookRing.classList.add('active');
    }
    try { this.surface.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  };

  private move = (e: PointerEvent) => {
    if (e.pointerId === this.joyId) { e.preventDefault(); this.updateJoy(e.clientX, e.clientY); this.hooks.onActivity(); }
    else if (e.pointerId === this.lookId) {
      e.preventDefault();
      const dx = e.clientX - this.lookLast.x, dy = e.clientY - this.lookLast.y;
      this.tapStart.moved += Math.hypot(dx, dy);
      this.lookLast = { x: e.clientX, y: e.clientY };
      const scale = e.pointerType === 'mouse' ? 0.0032 : 0.0048;
      this.flight.look(dx, dy, scale);
      if (e.pointerType !== 'mouse') this.lookRing.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      this.hooks.onActivity();
    }
  };

  private up = (e: PointerEvent) => {
    if (e.pointerId === this.joyId) {
      this.joyId = null;
      this.joyVec = { x: 0, y: 0 };
      this.joyKnob.style.transform = '';
      this.joyBase.style.setProperty('--thr', '0');
      this.joyBase.classList.remove('active');
      this.home();
    }
    if (e.pointerId === this.lookId) {
      const ts = this.tapStart;
      if (e.type === 'pointerup' && e.timeStamp - ts.t < 260 && ts.moved < 14) this.hooks.onTap?.();
      this.lookId = null;
      this.lookRing.classList.remove('active');
    }
  };

  private updateJoy(x: number, y: number) {
    let dx = x - this.joyCenter.x, dy = y - this.joyCenter.y;
    const len = Math.hypot(dx, dy);
    if (len > this.radius) { dx *= this.radius / len; dy *= this.radius / len; }
    this.joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    let vx = dx / this.radius, vy = dy / this.radius;
    const m = Math.hypot(vx, vy);
    const dz = this.deadzone;
    if (m < dz) { vx = 0; vy = 0; }
    else {
      // dead-zone remap + response curve for fine control at low deflection
      const t = Math.min(1, (m - dz) / (1 - dz)), c = Math.pow(t, this.expo) / m;
      vx *= c; vy *= c;
    }
    // throttle gauge around the joystick (shown in Challenge+)
    this.joyBase.style.setProperty('--thr', Math.min(1, Math.hypot(vx, vy)).toFixed(3));
    this.joyVec = { x: vx, y: -vy };
  }

  /**
   * Arrow keys only tilt / turn the view (never move): ↑ tilts up/back, ↓ forward/down,
   * ← → turn left/right. Short taps nudge precisely, holding speeds up smoothly.
   */
  private arrowLook(dt: number) {
    const k = this.keys, f = this.flight;
    const tx = (k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0), ty = (k.has('ArrowUp') ? 1 : 0) - (k.has('ArrowDown') ? 1 : 0);
    const a = 1 - Math.exp(-(tx || ty ? 5 : 9) * dt);
    this.lookVel.x += (tx * 1.7 - this.lookVel.x) * a;
    this.lookVel.y += (ty * 1.1 - this.lookVel.y) * a;
    if (Math.abs(this.lookVel.x) + Math.abs(this.lookVel.y) > 1e-4) {
      f.lastLook = performance.now();
      f.yawT -= this.lookVel.x * dt;
      f.pitchT = Math.max(-1.53, Math.min(1.53, f.pitchT + this.lookVel.y * dt));
    }
  }

  private applyDesk(dt: number) {
    const k = this.keys, f = this.flight;
    if (f.autopilot) { if ([...k].some((c) => /Key[WASD]|Arrow/.test(c))) f.stopAutopilot(); else return; }
    const dx = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0), dy = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    const fine = k.has('ShiftLeft') || k.has('ShiftRight');
    const cap = fine ? 0.15 : 1;
    if (dx || dy) {
      const m = Math.hypot(dx, dy);
      this.deskDir = { x: dx / m, y: dy / m };
      // ~2.4 s from standstill to full speed (speed scale is exponential, so the first second is fine control)
      // ~2.2 s from standstill to full speed, eased in and out
      this.throttle = this.throttle > cap ? Math.max(cap, this.throttle - dt * 1.5) : Math.min(cap, this.throttle + dt * (fine ? 0.3 : 0.46));
    } else this.throttle = Math.max(0, this.throttle - dt * 1.6);
    // speed should rise evenly: target speed = smoothstep-ish curve of the throttle, converted
    // back into the stick deflection the exponential speed scale expects
    const lo = f.minSpeed, hi = f.maxSpeed, t = this.throttle;
    const want = lo + (hi - lo) * (t * t * (3 - 2 * t) * 0.6 + t * 0.4);
    const mag = t <= 0 ? 0 : Math.min(1, Math.log(Math.max(want, lo * 1.0001) / lo) / Math.log(hi / lo));
    // touch stick still works (e.g. iPad keyboard + touch)
    const jm = Math.hypot(this.joyVec.x, this.joyVec.y);
    f.input.x = jm > 0.01 ? this.joyVec.x : this.deskDir.x * mag;
    f.input.y = jm > 0.01 ? this.joyVec.y : this.deskDir.y * mag;
    f.input.v = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
    f.input.boost = false;
    this.arrowLook(dt);
    this.joyBase.style.setProperty('--thr', this.throttle.toFixed(3));
  }

  get isTouching() { return this.joyId !== null || this.lookId !== null; }
  get usedTouch() { return this.touchActive; }

  /** Merge all input sources into the flight input each frame. */
  apply(dt = 1 / 60) {
    const k = this.keys, f = this.flight;
    if (this.desk) { this.applyDesk(dt); return; }
    if (f.autopilot) {
      if (this.joyId !== null || this.lookId !== null && this.touchActive || k.size > 0 && [...k].some((c) => /Key[WASD]|Arrow/.test(c))) f.stopAutopilot();
      else return;
    }
    let x = this.joyVec.x, y = this.joyVec.y, v = 0;
    if (k.has('KeyW')) y += 1;
    if (k.has('KeyS')) y -= 1;
    if (k.has('KeyD')) x += 1;
    if (k.has('KeyA')) x -= 1;
    this.arrowLook(dt);
    if (k.has('Space') || k.has('KeyE') || this.holdUp) v += 1;
    if (k.has('KeyQ') || k.has('KeyC') || this.holdDown) v -= 1;
    const m = Math.hypot(x, y);
    if (m > 1) { x /= m; y /= m; }
    f.input.x = x; f.input.y = y; f.input.v = Math.max(-1, Math.min(1, v));
    f.input.boost = this.holdBoost || k.has('ShiftLeft') || k.has('ShiftRight');
  }
}
