/**
 * A WebSocket to the realtime API that stays connected (backend `app.realtime.socket`).
 *
 * Protocol: the first message is `{type: "auth", token}`; the server answers `ready`, then sends
 * events. The client pings every 20 s. A dropped connection is reopened with exponential backoff;
 * after a reconnect the page must reload its data (events sent meanwhile are lost).
 */

export interface ServerMessage {
  type: string;
  board_id?: string | null;
  actor?: { id: string; name: string } | null;
  data?: unknown;
  ts?: string;
  client_mutation_id?: string | null;
}

/** connecting — first attempt; reconnecting — the connection was lost; closed — given up */
export type SocketStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

export const CloseCode = {
  BAD_MESSAGE: 4400,
  UNAUTHORIZED: 4401,
  FORBIDDEN: 4403,
  NOT_FOUND: 4404,
  IDLE: 4408,
  TRY_AGAIN_LATER: 1013,
} as const;

/** Codes after which reconnecting cannot help */
const FINAL_CODES = new Set<number>([
  CloseCode.BAD_MESSAGE,
  CloseCode.FORBIDDEN,
  CloseCode.NOT_FOUND,
]);

export interface RealtimeSocketOptions {
  /** Path on this origin, e.g. `/ws/boards/<id>` */
  path: string;
  getToken: () => string | null;
  /** A new access token after 4401; null means the session is gone */
  refreshToken: () => Promise<string | null>;
  /** `ready` and events; pongs are handled here */
  onMessage: (message: ServerMessage, info: { reconnected: boolean }) => void;
  onStatus?: (status: SocketStatus) => void;
  /** The socket gave up: access lost (4403), not found (4404), signed out (4401) */
  onClosed?: (code: number) => void;
  createSocket?: (url: string) => WebSocket;
  pingMs?: number;
  minDelayMs?: number;
  maxDelayMs?: number;
}

const OPEN = 1;

export function socketUrl(path: string, location: Location = window.location): string {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${location.host}${path}`;
}

export class RealtimeSocket {
  private socket: WebSocket | null = null;
  private status: SocketStatus = 'connecting';
  private stopped = false;
  private attempt = 0;
  private everReady = false;
  private authRetried = false;
  private sentToken = false;
  private lastMessageAt = 0;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly options: Required<
    Pick<RealtimeSocketOptions, 'pingMs' | 'minDelayMs' | 'maxDelayMs' | 'createSocket'>
  > &
    RealtimeSocketOptions;

  constructor(options: RealtimeSocketOptions) {
    this.options = {
      pingMs: 20_000,
      minDelayMs: 1_000,
      maxDelayMs: 30_000,
      createSocket: (url) => new WebSocket(url),
      ...options,
    };
  }

  start(): void {
    window.addEventListener('online', this.reconnectNow);
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    window.removeEventListener('online', this.reconnectNow);
    clearTimeout(this.retryTimer);
    clearInterval(this.pingTimer);
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      socket.close(1000);
    }
  }

  private setStatus(status: SocketStatus): void {
    if (status === this.status) return;
    this.status = status;
    this.options.onStatus?.(status);
  }

  private connect(): void {
    if (this.stopped) return;
    const socket = this.options.createSocket(socketUrl(this.options.path));
    this.socket = socket;
    socket.onopen = () => {
      const token = this.options.getToken();
      this.sentToken = token !== null;
      socket.send(JSON.stringify({ type: 'auth', token }));
    };
    socket.onmessage = (event: MessageEvent) => this.receive(event);
    socket.onclose = (event: CloseEvent) => this.closed(socket, event.code);
    // An error is always followed by close
    socket.onerror = null;
  }

  private receive(event: MessageEvent): void {
    this.lastMessageAt = Date.now();
    let message: ServerMessage;
    try {
      message = JSON.parse(String(event.data)) as ServerMessage;
    } catch {
      return;
    }
    if (message.type === 'pong') return;
    if (message.type === 'ready') {
      const reconnected = this.everReady;
      this.everReady = true;
      this.attempt = 0;
      this.authRetried = false;
      this.startPing();
      this.setStatus('open');
      this.options.onMessage(message, { reconnected });
      return;
    }
    this.options.onMessage(message, { reconnected: false });
  }

  private startPing(): void {
    clearInterval(this.pingTimer);
    const { pingMs } = this.options;
    this.pingTimer = setInterval(() => {
      const socket = this.socket;
      if (!socket || socket.readyState !== OPEN) return;
      // No pong for two intervals: the connection is dead without having said so
      if (Date.now() - this.lastMessageAt > pingMs * 2.5) {
        socket.close(4000);
        this.closed(socket, 4000);
        return;
      }
      socket.send(JSON.stringify({ type: 'ping' }));
    }, pingMs);
  }

  private closed(socket: WebSocket, code: number): void {
    if (socket !== this.socket || this.stopped) return;
    socket.onopen = socket.onmessage = socket.onclose = null;
    this.socket = null;
    clearInterval(this.pingTimer);

    if (FINAL_CODES.has(code)) {
      this.giveUp(code);
      return;
    }
    if (code === CloseCode.UNAUTHORIZED) {
      // An expired token is refreshed once; a visitor without a token cannot do better
      if (!this.sentToken || this.authRetried) {
        this.giveUp(code);
        return;
      }
      this.authRetried = true;
      this.setStatus(this.everReady ? 'reconnecting' : 'connecting');
      void this.options.refreshToken().then(
        (token) => (token ? this.connect() : this.giveUp(code)),
        () => this.scheduleReconnect(),
      );
      return;
    }
    this.scheduleReconnect();
  }

  private giveUp(code: number): void {
    this.stop();
    this.setStatus('closed');
    this.options.onClosed?.(code);
  }

  private scheduleReconnect(): void {
    this.setStatus(this.everReady ? 'reconnecting' : 'connecting');
    const { minDelayMs, maxDelayMs } = this.options;
    const base = Math.min(maxDelayMs, minDelayMs * 2 ** this.attempt);
    this.attempt += 1;
    // Jitter: many clients dropped at once do not come back at the same moment
    const delay = base / 2 + Math.random() * (base / 2);
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.connect(), delay);
  }

  /** The network is back: skip the remaining backoff. */
  private readonly reconnectNow = (): void => {
    if (this.stopped || this.socket) return;
    clearTimeout(this.retryTimer);
    this.connect();
  };
}
