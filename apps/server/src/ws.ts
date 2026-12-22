import { EventEmitter } from 'node:events';
import type { IncomingMessage } from 'node:http';
import type { Server as HttpServer } from 'node:http';
import { URL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { prisma } from './db.js';
import { toBallEvent } from './simulator.js';

export const MAX_WS_BUFFERED_BYTES = 1024 * 1024; // 1 MiB backpressure limit
export const HEARTBEAT_INTERVAL_MS = 15_000;

export interface RealtimeEnvelope {
  matchId: string;
  seq?: number;
  payload: string;
}

export class InMemoryEventBus extends EventEmitter {
  publish(envelope: RealtimeEnvelope): void {
    this.emit('message', envelope);
  }

  onMessage(listener: (envelope: RealtimeEnvelope) => void): () => void {
    this.on('message', listener);
    return () => {
      this.off('message', listener);
    };
  }
}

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
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', (ws, req) => {
      void this.handleConnection(ws, req);
    });

    this.unsubscribeBus = this.bus.onMessage((envelope) => {
      this.broadcast(envelope);
    });

    const interval = this.options.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL_MS;
    this.heartbeatTimer = setInterval(() => {
      this.runHeartbeat();
    }, interval);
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

  getClientCount(matchId?: string): number {
    if (matchId) return this.clientsByMatch.get(matchId)?.size ?? 0;
    let total = 0;
    for (const set of this.clientsByMatch.values()) total += set.size;
    return total;
  }

  private runHeartbeat(): void {
    for (const [matchId, set] of this.clientsByMatch.entries()) {
      for (const client of set) {
        if (client.ws.readyState !== WebSocket.OPEN) {
          this.removeClient(matchId, client);
          continue;
        }
        if (!client.alive) {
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
    if (set.size === 0) {
      this.clientsByMatch.delete(matchId);
    }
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
        client.lastSentSeq = envelope.seq;
      }
      this.safeSend(client, envelope.payload);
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
      since = n;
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
      lastSentSeq: since,
      alive: true,
    };

    ws.on('pong', () => {
      client.alive = true;
    });
    ws.on('close', () => {
      this.removeClient(matchId, client);
    });
    ws.on('error', () => {
      this.removeClient(matchId, client);
    });

    // 1. Subscribe first so live balls arriving during DB query are buffered
    let set = this.clientsByMatch.get(matchId);
    if (!set) {
      set = new Set();
      this.clientsByMatch.set(matchId, set);
    }
    set.add(client);

    try {
      // 2. Query missed balls after `since`
      const missed = await prisma.ball.findMany({
        where: {
          matchId,
          seq: { gt: since },
        },
        orderBy: { seq: 'asc' },
      });

      // 3. Send missed balls
      for (const row of missed) {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (row.seq <= client.lastSentSeq) continue;
        const ball = toBallEvent(row);
        const payload = JSON.stringify({
          type: 'ball',
          ...ball,
          replayed: true,
          serverTs: row.createdAt.getTime(),
        });
        if (!this.safeSend(client, payload)) return;
        client.lastSentSeq = row.seq;
      }

      // 4. Flush buffered live balls without duplicates
      while (client.buffer.length > 0) {
        if (ws.readyState !== WebSocket.OPEN) return;
        const item = client.buffer.shift()!;
        if (item.seq !== undefined) {
          if (item.seq <= client.lastSentSeq) continue;
          client.lastSentSeq = item.seq;
        }
        if (!this.safeSend(client, item.payload)) return;
      }

      client.replaying = false;
    } catch {
      this.removeClient(matchId, client);
      try {
        ws.close(1011, 'Replay failed');
      } catch {
        ws.terminate();
      }
    }
  }
}
