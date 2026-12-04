import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  RealtimeSocket,
  socketUrl,
  type RealtimeSocketOptions,
  type ServerMessage,
  type SocketStatus,
} from '@/shared/realtime/socket';
import { nth } from '@/test/fixtures';

/** A WebSocket the test drives by hand. */
class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  closedWith: number | null = null;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }

  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close(code: number) {
    this.closedWith = code;
    this.readyState = 3;
  }

  open() {
    this.readyState = 1;
    this.onopen?.();
  }

  receive(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }

  drop(code: number) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

const latest = () => nth(FakeSocket.all, -1);

function setup(overrides: Partial<RealtimeSocketOptions> = {}) {
  const messages: [ServerMessage, boolean][] = [];
  const statuses: SocketStatus[] = [];
  const closed: number[] = [];
  let token: string | null = 'token-1';
  const options: RealtimeSocketOptions = {
    path: '/ws/boards/b1',
    getToken: () => token,
    refreshToken: vi.fn(() => Promise.resolve('token-2')),
    onMessage: (message, { reconnected }) => messages.push([message, reconnected]),
    onStatus: (status) => statuses.push(status),
    onClosed: (code) => closed.push(code),
    createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
    ...overrides,
  };
  const socket = new RealtimeSocket(options);
  socket.start();
  return {
    socket,
    options,
    messages,
    statuses,
    closed,
    setToken: (value: string | null) => {
      token = value;
    },
  };
}

function connect(fake = latest()) {
  fake.open();
  fake.receive({ type: 'ready', data: { users: [] } });
}

beforeEach(() => {
  FakeSocket.all = [];
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(1);
});
afterEach(() => vi.useRealTimers());

describe('RealtimeSocket', () => {
  it('builds the address on this origin', () => {
    expect(socketUrl('/ws/me', { protocol: 'https:', host: 'app.test' } as Location)).toBe(
      'wss://app.test/ws/me',
    );
    expect(socketUrl('/ws/me', { protocol: 'http:', host: 'localhost:5173' } as Location)).toBe(
      'ws://localhost:5173/ws/me',
    );
  });

  it('authenticates first, then passes ready and events on', () => {
    const { messages, statuses } = setup();
    expect(latest().url).toMatch(/\/ws\/boards\/b1$/);
    latest().open();
    expect(latest().sent).toEqual([{ type: 'auth', token: 'token-1' }]);

    latest().receive({ type: 'ready', data: { users: [] } });
    latest().receive({ type: 'card.created', data: {} });
    latest().receive({ type: 'pong' });
    expect(statuses).toEqual(['open']);
    expect(messages.map(([message, reconnected]) => [message.type, reconnected])).toEqual([
      ['ready', false],
      ['card.created', false],
    ]);
  });

  it('pings and drops a connection that stopped answering', () => {
    setup({ pingMs: 1000 });
    connect();
    vi.advanceTimersByTime(1000);
    expect(latest().sent.at(-1)).toEqual({ type: 'ping' });
    latest().receive({ type: 'pong' });
    vi.advanceTimersByTime(2000);
    expect(latest().closedWith).toBeNull();
    // No answer for 2.5 intervals
    vi.advanceTimersByTime(2000);
    expect(nth(FakeSocket.all, 0).closedWith).toBe(4000);
  });

  it('reconnects with growing delays and reports the reconnect', () => {
    const { messages, statuses } = setup({ minDelayMs: 1000, maxDelayMs: 4000 });
    connect();
    latest().drop(1006);
    expect(statuses.at(-1)).toBe('reconnecting');
    expect(FakeSocket.all).toHaveLength(1);
    vi.advanceTimersByTime(1000);
    expect(FakeSocket.all).toHaveLength(2);

    // Still down: the next wait is twice as long
    latest().drop(1006);
    vi.advanceTimersByTime(1999);
    expect(FakeSocket.all).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.all).toHaveLength(3);

    connect();
    expect(statuses.at(-1)).toBe('open');
    expect(messages.at(-1)).toEqual([{ type: 'ready', data: { users: [] } }, true]);
  });

  it('reconnects at once when the network comes back', () => {
    setup({ minDelayMs: 10_000 });
    connect();
    latest().drop(1006);
    window.dispatchEvent(new Event('online'));
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('gives up when access is lost or the board is gone', () => {
    const { closed, statuses } = setup();
    connect();
    latest().drop(4403);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(closed).toEqual([4403]);
    expect(statuses.at(-1)).toBe('closed');
  });

  it('refreshes an expired token once', async () => {
    const { options, closed } = setup();
    latest().open();
    latest().drop(4401);
    await vi.waitFor(() => expect(FakeSocket.all).toHaveLength(2));
    expect(options.refreshToken).toHaveBeenCalledTimes(1);

    // The new token does not help either: stop
    latest().open();
    latest().drop(4401);
    expect(closed).toEqual([4401]);
    expect(options.refreshToken).toHaveBeenCalledTimes(1);
  });

  it('does not retry a visitor without a token', () => {
    const { closed, setToken, options } = setup({ getToken: () => null });
    setToken(null);
    latest().open();
    expect(latest().sent).toEqual([{ type: 'auth', token: null }]);
    latest().drop(4401);
    expect(options.refreshToken).not.toHaveBeenCalled();
    expect(closed).toEqual([4401]);
  });

  it('stops quietly', () => {
    const { socket, statuses, closed } = setup();
    connect();
    socket.stop();
    expect(latest().closedWith).toBe(1000);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(statuses).toEqual(['open']);
    expect(closed).toEqual([]);
  });
});
