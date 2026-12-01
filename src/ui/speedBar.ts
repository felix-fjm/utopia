/**
 * Big, thumb-friendly speed control (Challenge+). Unlike the native range input it reacts to a
 * drag that starts anywhere on the bar and works relatively: the value moves with the finger
 * from where it is, it never jumps to the touch point. Sliding the finger upward away from the
 * bar switches to fine adjustment (like scrubbing in iOS video players).
 */
export class SpeedBar {
  readonly el: HTMLDivElement;
  private fill: HTMLDivElement;
  private thumb: HTMLDivElement;
  private label: HTMLSpanElement;
  private fine: HTMLSpanElement;
  private value = 0.5;
  private drag: { id: number; x: number; y: number; v: number; lastX: number } | null = null;

  constructor(parent: HTMLElement, private onChange: (v: number) => void, private onActivity: () => void) {
    const el = document.createElement('div');
    el.id = 'speedbar';
    el.className = 'glass hide-immersive';
    el.innerHTML = `<div class="sb-ico">›</div><div class="sb-track"><div class="sb-fill"></div><div class="sb-thumb"></div></div><div class="sb-ico">»</div><span class="sb-label"></span><span class="sb-fine">fein</span>`;
    parent.appendChild(el);
    this.el = el;
    this.fill = el.querySelector('.sb-fill')!;
    this.thumb = el.querySelector('.sb-thumb')!;
    this.label = el.querySelector('.sb-label')!;
    this.fine = el.querySelector('.sb-fine')!;
    el.addEventListener('pointerdown', this.down, { passive: false });
    el.addEventListener('pointermove', this.move, { passive: false });
    el.addEventListener('pointerup', this.up);
    el.addEventListener('pointercancel', this.up);
    // stop the page/joystick/look handlers from seeing these touches
    for (const ev of ['touchstart', 'touchmove']) el.addEventListener(ev, (e) => { e.stopPropagation(); e.preventDefault(); }, { passive: false });
  }

  private trackWidth(): number { return (this.el.querySelector('.sb-track') as HTMLElement).getBoundingClientRect().width || 200; }

  private down = (e: PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (this.drag) return;
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, v: this.value, lastX: e.clientX };
    try { this.el.setPointerCapture(e.pointerId); } catch { /* */ }
    this.el.classList.add('active');
    this.onActivity();
  };

  private move = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    e.preventDefault(); e.stopPropagation();
    // scrub speed: full speed on the bar, slower the further the finger moves up
    const away = Math.max(0, d.y - e.clientY - 40);
    const k = away > 120 ? 0.15 : away > 50 ? 0.4 : 1;
    this.fine.classList.toggle('on', k < 1);
    const dx = e.clientX - d.lastX;
    d.lastX = e.clientX;
    this.set(Math.min(1, Math.max(0, this.value + (dx / this.trackWidth()) * k)));
    this.onChange(this.value);
    this.onActivity();
  };

  private up = (e: PointerEvent) => {
    if (!this.drag || e.pointerId !== this.drag.id) return;
    this.drag = null;
    this.el.classList.remove('active');
    this.fine.classList.remove('on');
  };

  get dragging() { return this.drag !== null; }

  set(v: number, text?: string) {
    this.value = v;
    const pct = (v * 100).toFixed(2) + '%';
    this.fill.style.width = pct;
    this.thumb.style.left = pct;
    if (text !== undefined) this.label.textContent = text;
  }
}
