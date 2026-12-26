import type { IncomingMessage } from 'node:http';
import type { Server as HttpServer } from 'node:http';
import { URL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { prisma } from './db.js';
import type { RealtimeEnvelope } from './realtimeBus.js';
import { toBallEvent } from './simulator/mappers.js';

export { InMemoryEventBus, type RealtimeBus, type RealtimeEnvelope } from './realtimeBus.js';

export const MAX_WS_BUFFERED_BYTES = 1024 * 1024;
export const HEARTBEAT_INTERVAL_MS = 15_000;
const REPLAY_PAGE = 200;
const REPLAY_HIGH_WATER = 256 * 1024;

interface WsClient {
  ws: WebSocket;
  matchId: string;
  replaying: boolean;
  buffer: RealtimeEnvelope[];
  lastSentSeq: number;
  alive: boolean;
}

export class WsHub {
  private wss: WebSocketServer | null = null;
  private clientsByMatch = new Map<string, Set<WsClient>>();
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private unsubscribeBus: (() => void) | null = null;

  constructor(
    private readonly bus: {
      onMessage: (listener: (envelope: RealtimeEnvelope) => void) => () => void;
    },
    private readonly options: {
      heartbeatIntervalMs?: number;
      maxBufferedBytes?: number;
    } = {}
  ) {}

  attach(server: HttpServer): void {
    if (this.wss) return;
    this.wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 });
    this.wss.on('connection', (ws, req) => {
      // Attach first: an unhandled 'error' event would crash the process.
      ws.on('error', () => ws.terminate());
      void this.handleConnection(ws, req).catch(() => ws.close(1011, 'Server error'));
    });
    this.unsubscribeBus = this.bus.onMessage((env) => this.broadcast(env));
    this.heartbeatTimer = setInterval(
      () => this.runHeartbeat(),
      this.options.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL_MS
    );
  }

  async close(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.unsubscribeBus) {
      this.unsubscribeBus();
      this.unsubscribeBus = null;
    }
    for (const set of this.clientsByMatch.values()) {
      for (const client of set) {
        try {
          client.ws.terminate();
        } catch {
          // Ignore
        }
      }
    }
    this.clientsByMatch.clear();
    if (this.wss) {
      const wss = this.wss;
      this.wss = null;
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    }
  }

  broadcast(envelope: RealtimeEnvelope): void {
    const set = this.clientsByMatch.get(envelope.matchId);
    if (!set || set.size === 0) return;

    for (const client of Array.from(set)) {
      if (client.replaying) {
        client.buffer.push(envelope);
        continue;
      }
      if (envelope.seq !== undefined) {
        if (envelope.seq <= client.lastSentSeq) continue;
        // A skipped seq (reordering or a pub/sub drop) is refilled from the database.
        if (envelope.seq > client.lastSentSeq + 1) {
          client.replaying = true;
          client.buffer.push(envelope);
          void this.catchUp(client);
          continue;
        }
        client.lastSentSeq = envelope.seq;
      }
      this.safeSend(client, envelope.payload);
    }
  }

  private runHeartbeat(): void {
    for (const [matchId, set] of this.clientsByMatch.entries()) {
      for (const client of set) {
        if (client.ws.readyState !== WebSocket.OPEN || !client.alive) {
          client.ws.terminate();
          this.removeClient(matchId, client);
          continue;
        }
        client.alive = false;
        try {
          client.ws.ping();
        } catch {
          client.ws.terminate();
          this.removeClient(matchId, client);
        }
      }
    }
  }

  private removeClient(matchId: string, client: WsClient): void {
    const set = this.clientsByMatch.get(matchId);
    if (!set) return;
    set.delete(client);
    if (set.size === 0) this.clientsByMatch.delete(matchId);
  }

  private safeSend(client: WsClient, payload: string): boolean {
    if (client.ws.readyState !== WebSocket.OPEN) {
      this.removeClient(client.matchId, client);
      return false;
    }
    const maxBytes = this.options.maxBufferedBytes ?? MAX_WS_BUFFERED_BYTES;
    if (client.ws.bufferedAmount > maxBytes) {
      try {
        client.ws.close(1008, 'Slow consumer buffer limit exceeded');
      } catch {
        client.ws.terminate();
      }
      this.removeClient(client.matchId, client);
      return false;
    }
    client.ws.send(payload);
    return true;
  }

  /** Sends every stored ball after the client's cursor, then buffered live events. */
  private async catchUp(client: WsClient): Promise<void> {
    const { ws, matchId } = client;
    try {
      for (;;) {
        for (;;) {
          const rows = await prisma.ball.findMany({
            where: { matchId, seq: { gt: client.lastSentSeq } },
            orderBy: { seq: 'asc' },
            take: REPLAY_PAGE,
          });
          for (const row of rows) {
            // Long replays wait for the socket to drain instead of being cut off.
            while (ws.readyState === WebSocket.OPEN && ws.bufferedAmount > REPLAY_HIGH_WATER) {
              await new Promise((resolve) => setTimeout(resolve, 20));
            }
            const payload = JSON.stringify({
              type: 'ball',
              ...toBallEvent(row),
              replayed: true,
              serverTs: row.createdAt.getTime(),
            });
            if (ws.readyState !== WebSocket.OPEN || !this.safeSend(client, payload)) return;
            client.lastSentSeq = row.seq;
          }
          if (rows.length < REPLAY_PAGE) break;
        }

        client.buffer.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
        while (client.buffer.length > 0) {
          const item = client.buffer.shift()!;
          if (item.seq !== undefined) {
            if (item.seq <= client.lastSentSeq) continue;
            client.lastSentSeq = item.seq;
          }
          if (!this.safeSend(client, item.payload)) return;
        }
        client.replaying = false;
        return;
      }
    } catch {
      this.removeClient(matchId, client);
      ws.close(1011, 'Replay failed');
    }
  }

  private async handleConnection(ws: WebSocket, req: IncomingMessage): Promise<void> {
    const parsedUrl = new URL(req.url ?? '/ws', 'http://localhost');
    const matchId = parsedUrl.searchParams.get('matchId') ?? 'demo';
    const sinceRaw = parsedUrl.searchParams.get('since');

    let since = 0;
    if (sinceRaw !== null && sinceRaw !== '') {
      const n = Number(sinceRaw);
      if (!Number.isInteger(n) || n < 0) {
        ws.close(1008, 'Invalid since query parameter');
        return;
      }
      since = Math.min(n, 2_147_483_647);
    }

    const match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      ws.close(1008, 'Match not found');
      return;
    }

    const client: WsClient = {
      ws,
      matchId,
      replaying: true,
      buffer: [],
      // A cursor ahead of the server (e.g. database reset) must not mute the client.
      lastSentSeq: Math.min(since, match.lastSeq),
      alive: true,
    };

    ws.on('pong', () => {
      client.alive = true;
    });
    ws.on('close', () => this.removeClient(matchId, client));

    // 1. Subscribe first so live balls arriving during DB query are buffered
    let set = this.clientsByMatch.get(matchId);
    if (!set) {
      set = new Set();
      this.clientsByMatch.set(matchId, set);
    }
    set.add(client);

    await this.catchUp(client);
  }
}
