/**
 * Duel transport: JSON messages through public MQTT brokers over secure WebSockets.
 * No direct phone-to-phone connection is needed, so it works on any network (5G carrier NAT,
 * hotel Wi-Fi …). Every message goes out on all brokers that are connected (redundancy); the
 * receiver drops duplicates. mqtt.js reconnects and resubscribes on its own, e.g. after Safari
 * was in the background while the invite link was shared.
 */
import type { MqttClient } from 'mqtt';

export const DEFAULT_BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];

export type Envelope = { s: string; n: number } & Record<string, unknown>;

export class Relay {
  readonly id = Math.random().toString(36).slice(2, 10);
  private clients: MqttClient[] = [];
  private n = 0;
  private seen = new Map<string, number>();
  private recent = new Set<string>();
  private closed = false;
  onMsg: ((m: Envelope) => void) | null = null;
  /** number of brokers currently connected */
  up = 0;
  onStatus: ((up: number) => void) | null = null;

  constructor(private urls: string[], private subTopic: string, private pubTopic: string) {}

  async open() {
    const { default: mqtt } = await import('mqtt');
    if (this.closed) return;
    for (const url of this.urls) {
      const c = mqtt.connect(url, { clientId: `utopia-${this.id}-${Math.random().toString(36).slice(2, 6)}`, clean: true, reconnectPeriod: 1500, connectTimeout: 8000, keepalive: 20, protocolVersion: 4 });
      c.on('connect', () => { c.subscribe(this.subTopic, { qos: 1 }); this.count(); });
      c.on('close', () => this.count());
      c.on('offline', () => this.count());
      c.on('error', () => this.count());
      c.on('message', (_t, buf) => {
        let m: Envelope;
        try { m = JSON.parse(new TextDecoder().decode(buf)); } catch { return; }
        if (!m || m.s === this.id) return;
        // drop duplicates (same message via two brokers / QoS 1 redelivery) and stale positions
        if (m.t === 'st') { const last = this.seen.get(m.s) ?? -1; if (m.n <= last) return; this.seen.set(m.s, m.n); }
        else { const k = `${m.s}:${m.n}`; if (this.recent.has(k)) return; this.recent.add(k); if (this.recent.size > 400) this.recent.clear(); }
        this.onMsg?.(m);
      });
      this.clients.push(c);
    }
  }

  private count() {
    const up = this.clients.filter((c) => c.connected).length;
    if (up !== this.up) { this.up = up; this.onStatus?.(up); }
  }

  /** control messages go with QoS 1 (delivered at least once), positions with QoS 0 */
  send(m: Record<string, unknown>, important = true) {
    if (this.closed) return;
    const env = JSON.stringify({ ...m, s: this.id, n: ++this.n });
    for (const c of this.clients) if (c.connected) c.publish(this.pubTopic, env, { qos: important ? 1 : 0 });
  }

  close() {
    this.closed = true;
    for (const c of this.clients) { try { c.end(true); } catch { /* */ } }
    this.clients = [];
  }
}
