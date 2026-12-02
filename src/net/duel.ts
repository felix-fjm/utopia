/**
 * Challenge+ / City-Tour duel: two phones race the same world and can shoot plasma at each other.
 *
 * Connection: one player creates a game key (e.g. "K7QF2"), the other enters it or opens the
 * shared link (…&duel=K7QF2). Messages travel through public MQTT brokers (see relay.ts), so it
 * works on any network. The handshake repeats until it gets through (Safari may drop the
 * connection while the link is being shared from the share sheet).
 *
 * Authority: each phone is the judge of hits on itself (it sees the incoming bolt against its
 * own exact position) and reports them back, so there is no server and no lag cheating.
 */
import * as THREE from 'three';
import { Relay, Envelope } from './relay';
import type { Challenge } from '../game/challenge';
import { segPointDist2 } from '../game/plasma';
import { WORLDS } from '../game/worlds';

type Msg =
  | { t: 'hello'; v: number }
  | { t: 'setup'; seed: number; world: number; mode: string }
  | { t: 'ready'; world: number }
  | { t: 'go'; id: number }
  | { t: 'bye' }
  | { t: 'st'; p: [number, number, number]; yaw: number; g: number; l: number; tt: number }
  | { t: 'shot'; p: [number, number, number]; v: [number, number, number]; id: number }
  | { t: 'hit'; id: number }
  | { t: 'fin'; total: number };

export interface DuelHooks {
  /** world position of the local pilot */
  myPos(): THREE.Vector3;
  myYaw(): number;
  /** switch to the host's city (base seed) before preparing the world */
  setBaseSeed(seed: number): void;
  baseSeed(): number;
}

const ALPH = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export class Duel {
  role: 'host' | 'guest' | null = null;
  key = '';
  connected = false;
  oppGate = 0;
  oppLives = 10;
  oppTotal: number | null = null;
  myTotal: number | null = null;
  /** hits I landed / took */
  scored = 0;
  taken = 0;
  private relay: Relay | null = null;
  private helloTimer = 0;
  private setupKey = '';
  private lastGo = -1;
  private joinT0 = 0;
  private loading: Promise<void> = Promise.resolve();
  private el: HTMLElement;
  private sendAcc = 0;
  private ship: THREE.Group;
  private shipGlow: THREE.Sprite;
  private buf: { t: number; p: THREE.Vector3; yaw: number }[] = [];
  private trail: THREE.InstancedMesh;
  private trailPts: THREE.Vector3[] = [];
  private trailAcc = 0;
  private oppMark: HTMLElement;
  private readyGuest = false;
  private tmp = new THREE.Vector3();
  private lastRx = 0;

  constructor(private ch: Challenge, private camera: THREE.PerspectiveCamera, private hooks: DuelHooks, private brokers: string[]) {
    this.el = document.getElementById('gduel')!;
    this.ship = this.buildShip();
    this.shipGlow = this.ship.getObjectByName('glow') as THREE.Sprite;
    this.ship.visible = false;
    ch.group.add(this.ship);
    this.trail = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: '#ff4ad8', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }), 40);
    this.trail.frustumCulled = false; this.trail.count = 0;
    ch.group.add(this.trail);
    this.oppMark = document.createElement('div');
    this.oppMark.id = 'gopp';
    this.oppMark.innerHTML = '<div class="dot"></div><span></span>';
    document.getElementById('ui')!.appendChild(this.oppMark);
    ch.onEvent = (e) => {
      if (!this.connected) return;
      if (e.type === 'shot') this.send({ t: 'shot', p: [e.pos.x, e.pos.y, e.pos.z], v: [e.vel.x, e.vel.y, e.vel.z], id: e.id }, false);
      else if (e.type === 'finish') { this.myTotal = e.total; this.send({ t: 'fin', total: e.total }); this.showResult(); }
    };
    this.renderLobby();
    const join = new URLSearchParams(location.search).get('duel');
    if (join) void this.join(join);
  }

  private buildShip() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.ConeGeometry(2.6, 9, 10).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ff5ad8', fog: false, toneMapped: false }));
    const wing = new THREE.Mesh(new THREE.BoxGeometry(11, 0.5, 3), new THREE.MeshBasicMaterial({ color: '#ffd0f4', fog: false, toneMapped: false }));
    wing.position.z = 1.5;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(7, 0.35, 6, 32), new THREE.MeshBasicMaterial({ color: '#ff9af0', transparent: true, opacity: 0.7, fog: false, toneMapped: false }));
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const c = cv.getContext('2d')!; const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,190,245,1)'); gr.addColorStop(0.3, 'rgba(255,70,210,0.55)'); gr.addColorStop(1, 'rgba(255,40,200,0)');
    c.fillStyle = gr; c.fillRect(0, 0, 64, 64);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }));
    glow.name = 'glow'; glow.scale.set(26, 26, 1);
    const lc = document.createElement('canvas'); lc.width = 256; lc.height = 64;
    const l = lc.getContext('2d')!; l.font = '700 34px -apple-system, Helvetica, Arial'; l.textAlign = 'center'; l.fillStyle = '#ffd6f6'; l.fillText('GEGNER', 128, 44);
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(lc), depthWrite: false, depthTest: false, fog: false, transparent: true }));
    label.scale.set(24, 6, 1); label.position.y = 11;
    g.add(body, wing, ring, glow, label);
    g.name = 'opponent';
    return g;
  }

  // ------------------------------------------------------------------ lobby UI
  private renderLobby(status = '') {
    const s = this.el;
    if (!this.role) {
      s.innerHTML = `<div class="dl-row"><button id="dl-host" class="sec">⚔︎ Duell erstellen</button><input id="dl-key" maxlength="5" placeholder="Schlüssel" autocapitalize="characters" autocomplete="off" spellcheck="false"><button id="dl-join" class="sec">Beitreten</button></div>${status ? `<p class="dl-st">${status}</p>` : ''}`;
      this.tap('dl-host', () => void this.host());
      this.tap('dl-join', () => { const k = (document.getElementById('dl-key') as HTMLInputElement).value; void this.join(k); });
      const inp = document.getElementById('dl-key') as HTMLInputElement;
      inp.addEventListener('pointerdown', (e) => e.stopPropagation());
      inp.addEventListener('input', () => { inp.value = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
      this.setStartBtn(null);
      return;
    }
    const w = WORLDS[this.ch.startWorld];
    if (this.role === 'host') {
      s.innerHTML = `<div class="dl-key">Spielschlüssel <b>${this.key}</b></div>
        <div class="dl-row"><button id="dl-share" class="sec">Link teilen</button><button id="dl-leave" class="sec">Abbrechen</button></div>
        <p class="dl-st">${this.connected ? `✅ Mitspieler verbunden${this.readyGuest ? '' : ' – lädt die Welt …'} · Duell in <b>Welt ${w.n} · ${w.name}</b>` : status || 'Warte auf Mitspieler … Schick ihm den Schlüssel oder den Link.'}</p>`;
      this.tap('dl-share', () => void this.share());
    } else {
      s.innerHTML = `<div class="dl-key">Duell <b>${this.key}</b></div><div class="dl-row"><button id="dl-leave" class="sec">Verlassen</button></div>
        <p class="dl-st">${this.connected ? `✅ Verbunden · Duell in <b>Welt ${w.n} · ${w.name}</b> – der Gastgeber startet.` : status || 'Verbinde …'}</p>`;
    }
    this.tap('dl-leave', () => this.leave());
    this.setStartBtn(this.role === 'host' ? (this.connected && this.readyGuest ? 'Duell starten' : 'Warte auf Mitspieler …') : 'Warte auf Start …');
  }

  /** while in a duel, the start button belongs to the duel */
  private setStartBtn(label: string | null) {
    const b = document.getElementById('gstartbtn')!;
    const gw = document.getElementById('gworlds')!;
    if (label === null) { b.textContent = 'Start'; b.classList.remove('dl-wait'); gw.classList.remove('dl-lock'); b.onpointerdown = null; return; }
    b.textContent = label;
    b.classList.toggle('dl-wait', label !== 'Duell starten');
    gw.classList.toggle('dl-lock', this.role === 'guest' || this.connected);
  }

  private tap(id: string, fn: () => void) {
    document.getElementById(id)?.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); fn(); });
  }

  private async share() {
    const u = new URL(location.href); u.searchParams.delete('voyage'); u.searchParams.set('duel', this.key);
    if (!u.searchParams.get('mode')) u.searchParams.set('mode', 'challenge2');
    const url = u.toString();
    const text = `UTOPIA Challenge+ Duell – Schlüssel ${this.key}`;
    try {
      if (navigator.share) { await navigator.share({ title: 'UTOPIA Duell', text, url }); return; }
      await navigator.clipboard.writeText(`${text}\n${url}`);
      this.flash('Link kopiert');
    } catch { /* cancelled */ }
  }

  private flash(msg: string) {
    const t = document.getElementById('gtoast');
    if (!t) return;
    t.innerHTML = msg; t.classList.add('show');
    window.setTimeout(() => t.classList.remove('show'), 1800);
  }

  // ------------------------------------------------------------------ networking
  private topic(k: string) { return `utopia-duel/v2/${k}`; }

  private openRelay(sub: string, pub: string) {
    const r = new Relay(this.brokers, sub, pub);
    this.relay = r;
    r.onMsg = (m) => void this.onMsg(m as unknown as Msg & Envelope);
    r.onStatus = (up) => { if (!up && this.role && !this.connected) this.renderLobby('Verbinde mit dem Duell-Dienst …'); else if (up && this.role && !this.connected) this.renderLobby(); };
    void r.open().catch(() => this.fail(new Error('Duell-Dienst nicht erreichbar')));
    // no broker after 12 s → network problem
    window.setTimeout(() => { if (this.relay === r && !r.up && !this.connected) this.renderLobby('⚠️ Der Duell-Dienst ist nicht erreichbar. Internet prüfen – es wird weiter versucht …'); }, 12000);
  }

  host() {
    this.leave(true);
    this.role = 'host';
    this.key = Array.from({ length: 5 }, () => ALPH[(Math.random() * ALPH.length) | 0]).join('');
    this.openRelay(this.topic(this.key) + '/g', this.topic(this.key) + '/h');
    this.renderLobby();
  }

  join(raw: string) {
    const key = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (key.length < 4) { this.renderLobby('Bitte den Schlüssel deines Mitspielers eingeben.'); return; }
    this.leave(true);
    this.role = 'guest';
    this.key = key;
    this.joinT0 = performance.now();
    this.openRelay(this.topic(key) + '/h', this.topic(key) + '/g');
    // knock until the host answers (he may be in the share sheet right now)
    this.helloTimer = window.setInterval(() => {
      if (this.setupKey) return;
      this.relay?.send({ t: 'hello', v: 2 });
      if (performance.now() - this.joinT0 > 20000 && !this.connected) this.renderLobby(`Noch keine Antwort vom Gastgeber (${this.key}). Ist sein Spiel noch geöffnet? Es wird weiter versucht …`);
    }, 1000);
    this.renderLobby();
  }

  private fail(e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    this.leave(true);
    this.renderLobby(`⚠️ ${msg}`);
  }

  private lost() {
    if (!this.connected) return;
    this.connected = false;
    this.ship.visible = false;
    this.oppMark.classList.remove('on');
    this.flash('⚠️ Verbindung zum Gegner unterbrochen – warte …');
    this.renderLobby('Verbindung unterbrochen – warte auf den Mitspieler …');
  }

  leave(silent = false) {
    try { this.relay?.send({ t: 'bye' }); } catch { /* */ }
    const r = this.relay;
    window.setTimeout(() => r?.close(), 300);
    clearInterval(this.helloTimer);
    this.relay = null; this.connected = false; this.role = null; this.readyGuest = false; this.setupKey = ''; this.lastGo = -1;
    this.ch.duel = false;
    this.ship.visible = false;
    this.oppMark.classList.remove('on');
    this.oppTotal = this.myTotal = null;
    if (!silent) this.renderLobby();
  }

  private send(m: Msg, important = true) { this.relay?.send(m as unknown as Record<string, unknown>, important); }

  private async onMsg(m: Msg) {
    this.lastRx = performance.now();
    if (m.t === 'bye') { this.lost(); if (this.role === 'guest') { this.leave(true); this.renderLobby('Der Gastgeber hat das Duell beendet.'); } else this.readyGuest = false; return; }
    if (!this.connected) {
      this.connected = true;
      this.ch.duel = true;
      this.renderLobby();
    }
    switch (m.t) {
      case 'hello':
        // host: (re)send the world; repeated hellos are harmless
        if (this.role === 'host') this.send({ t: 'setup', seed: this.hooks.baseSeed(), world: this.ch.startWorld, mode: new URLSearchParams(location.search).get('mode') ?? '' });
        break;
      case 'setup': {
        if (this.role !== 'guest') break;
        const k = `${m.seed}:${m.world}`;
        if (k !== this.setupKey) {
          this.setupKey = k;
          this.renderLobby('Lade die Welt des Gastgebers …');
          this.hooks.setBaseSeed(m.seed);
          this.loading = (async () => {
            while (this.ch.busy) await new Promise((r) => setTimeout(r, 100));
            await this.ch.selectWorld(m.world);
          })();
        }
        // repeated setups (several hellos in flight) wait for the same load before saying "ready"
        await this.loading;
        if (this.setupKey !== k) break;
        this.renderLobby();
        this.send({ t: 'ready', world: m.world });
        break;
      }
      case 'ready': if (this.role === 'host' && m.world === this.ch.startWorld) { this.readyGuest = true; this.renderLobby(); } break;
      case 'go': if (m.id !== this.lastGo) { this.lastGo = m.id; this.start(); } break;
      case 'st': {
        this.oppGate = m.g; this.oppLives = m.l;
        this.buf.push({ t: performance.now(), p: new THREE.Vector3(...m.p), yaw: m.yaw });
        if (this.buf.length > 20) this.buf.shift();
        this.ship.visible = true;
        break;
      }
      case 'shot': this.ch.plasma?.fire(new THREE.Vector3(...m.p), new THREE.Vector3(...m.v), false, undefined, 1e6 + m.id); break;
      case 'hit': this.scored++; this.flash(`🎯 <b>Treffer beim Gegner!</b> (${this.scored})`); break;
      case 'fin': this.oppTotal = m.total; this.showResult(); break;
    }
  }

  /** host taps "Duell starten" */
  startDuel() {
    if (this.role !== 'host' || !this.connected || !this.readyGuest) return;
    const id = Date.now();
    this.send({ t: 'go', id });
    this.start();
  }

  /** host changed the world in the start screen: tell the guest */
  worldChanged() {
    if (this.role === 'host' && this.connected) { this.readyGuest = false; this.send({ t: 'setup', seed: this.hooks.baseSeed(), world: this.ch.startWorld, mode: new URLSearchParams(location.search).get('mode') ?? '' }); this.renderLobby(); }
  }

  private start() {
    this.oppTotal = this.myTotal = null; this.scored = this.taken = 0; this.oppGate = 0;
    this.ch.startSide = this.role === 'host' ? -22 : 22;
    this.ch.reset();
    this.ch.begin();
    this.oppMark.classList.add('on');
  }

  private showResult() {
    const info = document.getElementById('gwininfo');
    if (!info || this.myTotal === null) return;
    let line: string;
    if (this.oppTotal === null) line = `<b class="duel">⚔︎ Gegner noch unterwegs (Tor ${this.oppGate + 1}/${this.ch.gates.length}) …</b>`;
    else if (this.myTotal <= this.oppTotal) line = `<b class="duel win">🏆 DU HAST DAS DUELL GEWONNEN!</b> Gegner: ${fmt(this.oppTotal)}`;
    else line = `<b class="duel lose">Der Gegner war schneller: ${fmt(this.oppTotal)}</b>`;
    line += `<br>Treffer gelandet: ${this.scored} · kassiert: ${this.taken}`;
    let el = document.getElementById('gduelres');
    if (!el) { el = document.createElement('p'); el.id = 'gduelres'; info.parentElement!.insertBefore(el, info); }
    el.innerHTML = line;
  }

  dispose() {
    this.leave(true);
    this.oppMark.remove();
  }

  // ------------------------------------------------------------------ per frame
  update(dt: number, ox: number, oz: number) {
    if (!this.relay) return;
    // heartbeat: the other phone sends ~12×/s; silence = gone (closed app, lost network) – recovers when it comes back
    if (this.connected && performance.now() - this.lastRx > 10000) this.lost();
    if (!this.connected && this.role === 'host') return;
    const me = this.hooks.myPos();
    // send my state ~12×/s
    this.sendAcc += dt;
    if (this.sendAcc > 0.08) {
      this.sendAcc = 0;
      this.send({ t: 'st', p: [me.x, me.y, me.z], yaw: this.hooks.myYaw(), g: this.ch.current, l: this.ch.lives, tt: this.ch.time + this.ch.penalty }, false);
    }
    // incoming bolts: I judge hits on myself
    if (this.ch.plasma && this.ch.running) for (const b of this.ch.plasma.bolts) {
      if (b.mine || b.dead) continue;
      if (segPointDist2(b.prev, b.pos, me) < 7 * 7) {
        b.dead = true;
        if (this.ch.damage('Vom Gegner getroffen!')) { this.taken++; this.send({ t: 'hit', id: b.id }); }
      }
    }
    // opponent ship: render ~120 ms in the past, interpolated
    const now = performance.now() - 120;
    const B = this.buf;
    if (B.length) {
      let i = B.length - 1;
      while (i > 0 && B[i - 1].t > now) i--;
      const a = B[Math.max(0, i - 1)], b = B[i];
      const k = b.t > a.t ? THREE.MathUtils.clamp((now - a.t) / (b.t - a.t), 0, 1.2) : 1;
      this.tmp.copy(a.p).lerp(b.p, k);
      this.ship.position.copy(this.tmp);
      this.ship.rotation.y = a.yaw + (b.yaw - a.yaw) * k;
      (this.ship.children[2] as THREE.Mesh).rotation.z += dt * 2;
      this.shipGlow.material.opacity = 0.8 + 0.2 * Math.sin(now * 0.01);
      // trail
      this.trailAcc += dt;
      if (this.trailAcc > 0.05) { this.trailAcc = 0; this.trailPts.unshift(this.tmp.clone()); if (this.trailPts.length > 40) this.trailPts.pop(); }
      const m = new THREE.Matrix4();
      this.trailPts.forEach((p, j) => { const s = 2.2 * (1 - j / 40); m.makeScale(s, s, s).setPosition(p); this.trail.setMatrixAt(j, m); });
      this.trail.count = this.trailPts.length;
      this.trail.instanceMatrix.needsUpdate = true;
      this.updateMark(me, ox, oz);
    }
  }

  private updateMark(me: THREE.Vector3, ox: number, oz: number) {
    const p = this.ship.position;
    const rel = this.tmp.set(p.x - ox, p.y, p.z - oz);
    const cs = rel.clone().applyMatrix4(this.camera.matrixWorldInverse);
    const ndc = rel.project(this.camera);
    const W = window.innerWidth, H = window.innerHeight;
    const d = me.distanceTo(p);
    (this.oppMark.lastElementChild as HTMLElement).textContent = `Gegner · Tor ${Math.min(this.ch.gates.length, this.oppGate + 1)} · ${d >= 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d) + ' m'}`;
    let x: number, y: number;
    if (cs.z < 0 && Math.abs(ndc.x) < 0.95 && Math.abs(ndc.y) < 0.9) { x = (ndc.x * 0.5 + 0.5) * W; y = (-ndc.y * 0.5 + 0.5) * H - 26; this.oppMark.classList.remove('edge'); }
    else {
      const ang = Math.atan2(-(cs.y || -1e-3), cs.x);
      x = W / 2 + Math.cos(ang) * W * 0.44; y = H / 2 + Math.sin(ang) * H * 0.4;
      this.oppMark.classList.add('edge');
    }
    this.oppMark.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }
}

function fmt(t: number) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
}
