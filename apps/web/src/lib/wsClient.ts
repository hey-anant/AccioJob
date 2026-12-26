import type { BallEvent, MatchMeta, MatchSnapshot } from '@krikbuzz/shared';
import { api } from './api';
import { resync } from './resync';
import {
  useMatchStore,
  type ChatMessageItem,
  type LeaderboardEntry,
  type SummaryItem,
} from '../store/useMatchStore';

type WsInboundMessage =
  | ({ type: 'ball' } & BallEvent)
  | { type: 'commentary'; ballSeq: number; commentary: string }
  | { type: 'leaderboard'; leaderboard: LeaderboardEntry[] }
  | { type: 'chat'; message: ChatMessageItem }
  | { type: 'summary'; cycle: number; innings: number; highlights: string[]; summaryText: string; matchId: string }
  | { type: 'state'; match: MatchMeta; state: MatchSnapshot }
  | { type: 'match_status'; match: MatchMeta };

export class MatchWsClient {
  private ws: WebSocket | null = null;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private closedManually = false;
  private gapSyncInFlight = false;

  constructor(private readonly matchId: string) {}

  start(): void {
    this.closedManually = false;
    window.addEventListener('online', this.reconnectNow);
    this.connect();
  }

  private reconnectNow = (): void => {
    if (this.reconnectTimer === null) return;
    window.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.connect();
  };

  stop(): void {
    this.closedManually = true;
    window.removeEventListener('online', this.reconnectNow);
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  private connect(): void {
    if (this.closedManually) return;
    this.reconnectTimer = null;
    const store = useMatchStore.getState();
    store.setConnectionStatus(this.reconnectAttempt > 0 ? 'reconnecting' : 'reconnecting');

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(
      this.matchId
    )}&since=${store.lastSeq}`;

    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      if (this.reconnectAttempt > 0) void resync(this.matchId);
      this.reconnectAttempt = 0;
      useMatchStore.getState().setConnectionStatus('live');
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as WsInboundMessage;
        this.handleMessage(msg);
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onclose = () => {
      if (this.closedManually) {
        useMatchStore.getState().setConnectionStatus('offline');
        return;
      }
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      // onclose will handle reconnect
    };
  }

  private handleMessage(msg: WsInboundMessage): void {
    const store = useMatchStore.getState();

    if (msg.type === 'ball') {
      // Ignore duplicates
      if (msg.seq <= store.lastSeq) return;
      // Detect sequence gap -> refetch missing balls via REST
      if (store.lastSeq > 0 && msg.seq > store.lastSeq + 1) {
        void this.refetchGap(store.lastSeq);
        return;
      }
      store.applyLiveBall(msg);
      return;
    }

    if (msg.type === 'commentary') {
      store.applyCommentary(msg.ballSeq, msg.commentary);
      return;
    }

    if (msg.type === 'leaderboard') {
      store.setLeaderboard(msg.leaderboard);
      return;
    }

    if (msg.type === 'chat') {
      store.addChatMessage(msg.message);
      return;
    }

    if (msg.type === 'summary') {
      const summary: SummaryItem = {
        matchId: msg.matchId,
        cycle: msg.cycle,
        innings: msg.innings,
        highlights: msg.highlights,
        summaryText: msg.summaryText,
      };
      store.addSummary(summary);
      return;
    }

    if (msg.type === 'state') {
      store.applyResetState(msg.match, msg.state);
      return;
    }

    if (msg.type === 'match_status') {
      store.applyMatchStatus(msg.match);
    }
  }

  private async refetchGap(since: number): Promise<void> {
    if (this.gapSyncInFlight) return;
    this.gapSyncInFlight = true;
    try {
      const { balls } = await api.getBallsSince(this.matchId, since);
      const store = useMatchStore.getState();
      for (const b of balls) {
        if (b.seq > useMatchStore.getState().lastSeq) {
          store.applyLiveBall(b);
        }
      }
    } catch {
      // Next reconnect or ball will retry
    } finally {
      this.gapSyncInFlight = false;
    }
  }

  private scheduleReconnect(): void {
    const store = useMatchStore.getState();
    if (!navigator.onLine) {
      store.setConnectionStatus('offline');
    } else {
      store.setConnectionStatus('reconnecting');
    }

    const base = Math.min(15_000, 500 * 2 ** this.reconnectAttempt);
    const jitter = Math.floor(Math.random() * 400);
    this.reconnectAttempt += 1;

    this.reconnectTimer = window.setTimeout(() => {
      this.connect();
    }, base + jitter);
  }
}
