/** Auto-reconnecting WebSocket client with guaranteed `since=<lastSeq>` catch-up & latency telemetry. */

export type WsStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

export interface WsCallbacks {
  onStatus: (status: WsStatus) => void;
  onMessage: (data: any) => void;
  onLatency: (rttMs: number, oneWayMs: number | null) => void;
  onInstance: (instanceId: string) => void;
  getLastSeq: () => number;
}

function buildWsUrl(matchId: string, since: number): string {
  const envWs = (import.meta.env.VITE_WS_BASE_URL as string | undefined)?.replace(/\/$/, '');
  const envApi = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '');
  let base = '';
  if (envWs) {
    base = envWs;
  } else if (envApi) {
    base = envApi.replace(/^http/, 'ws');
  } else {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    base = `${proto}//${window.location.host}`;
  }
  return `${base}/ws?matchId=${encodeURIComponent(matchId)}&since=${Math.max(0, since)}`;
}

export class MatchSocketClient {
  private matchId: string;
  private cb: WsCallbacks;
  private ws: WebSocket | null = null;
  private stopped = false;
  private attempt = 0;
  private retryTimer: number | null = null;
  private pingTimer: number | null = null;
  private opened = 0;
  private heard = 0;

  constructor(matchId: string, cb: WsCallbacks) {
    this.matchId = matchId;
    this.cb = cb;
  }

  start(): void {
    this.stopped = false;
    window.addEventListener('online', this.online);
    window.addEventListener('offline', this.lost);
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    window.removeEventListener('online', this.online);
    window.removeEventListener('offline', this.lost);
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
  }

  sendReaction(emoji: string): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'reaction', emoji }));
    }
  }

  private connect(): void {
    if (this.stopped) return;
    if (!navigator.onLine) {
      this.cb.onStatus('offline');
      this.scheduleRetry();
      return;
    }

    this.cb.onStatus(this.attempt === 0 ? 'connecting' : 'reconnecting');
    const url = buildWsUrl(this.matchId, this.cb.getLastSeq());
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.opened = this.heard = performance.now();
      this.cb.onStatus('live');
      this.sendPing();
      if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => {
        // A phone that walks out of signal keeps a socket that looks open. Silence is the only sign.
        if (performance.now() - this.heard > 13000) this.lost(); else this.sendPing();
      }, 5000);
    };

    ws.onmessage = (event) => {
      this.heard = performance.now();
      try {
        const data = JSON.parse(event.data);
        if (data.instance_id) this.cb.onInstance(data.instance_id);
        if (data.type === 'pong' && typeof data.client_ts_ms === 'number') {
          const rtt = Math.max(1, Date.now() - data.client_ts_ms);
          this.cb.onLatency(rtt, null);
          if (typeof data.viewers === 'number') this.cb.onMessage({ type: 'viewers', viewers: data.viewers });
          return;
        }
        if (data.type === 'ball' && typeof data.server_ts_ms === 'number') {
          const estOneWay = Math.max(0, Date.now() - data.server_ts_ms);
          this.cb.onLatency(0, estOneWay);
        }
        this.cb.onMessage(data);
      } catch {
        // ignore malformed frames
      }
    };

    ws.onerror = () => {
      // handled in onclose
    };

    ws.onclose = (event) => {
      if (event.code === 1008) { this.stopped = true; this.cb.onStatus('offline'); return; } // no such match
      this.ended();
    };
  }

  private ended(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.stopped) return;
    this.cb.onStatus(navigator.onLine ? 'reconnecting' : 'offline');
    this.scheduleRetry();
  }

  /** Drops a dead connection without waiting for the browser to notice. */
  private lost = (): void => {
    if (this.stopped || !this.ws) return;
    this.ws.onclose = this.ws.onmessage = this.ws.onopen = null;
    this.ws.close();
    this.ws = null;
    this.ended();
  };

  private sendPing(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'ping', client_ts_ms: Date.now() }));
    }
  }

  /** Coming back online should not wait for the timer. */
  private online = (): void => { if (!this.stopped && (!this.ws || this.ws.readyState > 1)) { this.attempt = 0; this.connect(); } };

  private scheduleRetry(): void {
    // Only a connection that lasted counts as recovered, so a server that drops everyone is not hammered
    if (this.opened && performance.now() - this.opened > 5000) this.attempt = 0;
    this.opened = 0;
    this.attempt += 1;
    // Random spread: when a tower comes back, thousands of phones must not knock at the same instant
    const delay = Math.min(12000, 500 * Math.pow(1.7, Math.min(this.attempt, 7))) * (0.6 + Math.random() * 0.8);
    if (this.retryTimer !== null) window.clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => this.connect(), delay);
  }
}
