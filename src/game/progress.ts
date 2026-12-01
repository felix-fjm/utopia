/**
 * Challenge+ save game, per device: a random device id is created once and the progress of every
 * world (gate reached, clock, lives, hits, penalty minutes, completions, best time) is kept in the
 * browser's storage under that id. Jumping between worlds resumes exactly where you left off.
 */
export interface WorldSave {
  gate: number;       // next gate (0-based); 0 = not started
  time: number;       // clock in this world (s, without penalties)
  penalty: number;    // penalty seconds in this world
  lives: number;
  hits: number;
  pm: number;         // penalty minutes
  done: number;       // how often completed
  best: number | null; // best total (s) for this world
  last: number | null; // last completed total (s)
}

const ID_KEY = 'utopia-device-id';

export function deviceId(): string {
  try {
    let id = localStorage.getItem(ID_KEY);
    if (!id) {
      id = (crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
      localStorage.setItem(ID_KEY, id);
    }
    return id;
  } catch { return 'no-storage'; }
}

export const freshSave = (lives: number): WorldSave => ({ gate: 0, time: 0, penalty: 0, lives, hits: 0, pm: 0, done: 0, best: null, last: null });

export class Progress {
  readonly id = deviceId();
  private key = `utopia-ch2-progress-${this.id}`;
  private data: { v: 1; worlds: Record<string, WorldSave> } = { v: 1, worlds: {} };

  constructor(private seed: number, private lives: number) {
    try { const s = localStorage.getItem(this.key); if (s) this.data = JSON.parse(s); } catch { /* corrupt / private mode */ }
    if (!this.data?.worlds) this.data = { v: 1, worlds: {} };
    // ask the browser not to evict our storage (Safari may otherwise clear it after weeks of non-use)
    try { void navigator.storage?.persist?.(); } catch { /* */ }
  }

  setSeed(seed: number) { this.seed = seed; }
  private k(w: number) { return `${this.seed}:${w}`; }
  get(w: number): WorldSave { return { ...freshSave(this.lives), ...(this.data.worlds[this.k(w)] ?? {}) }; }
  set(w: number, s: WorldSave) {
    this.data.worlds[this.k(w)] = s;
    try { localStorage.setItem(this.key, JSON.stringify(this.data)); } catch { /* quota / private mode */ }
  }
  /** wipe everything of this device (settings button) */
  clear() { this.data = { v: 1, worlds: {} }; try { localStorage.removeItem(this.key); } catch { /* */ } }
}
