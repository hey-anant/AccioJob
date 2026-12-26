import type {
  BallEvent,
  MatchMeta,
  MatchSnapshot,
  OpenOverInfo,
  PredictionBucket,
  PublicUser,
} from '@krikbuzz/shared';
import type {
  ChatMessageItem,
  LeaderboardEntry,
  SummaryItem,
} from '../store/useMatchStore';
import { useMatchStore } from '../store/useMatchStore';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
  }
}

async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    // An expired or revoked token: sign out and ask the fan to sign in again.
    if (res.status === 401 && options.token) {
      const store = useMatchStore.getState();
      store.logout();
      store.openAuthModal('Your session expired. Please sign in again.');
    }
    throw new ApiError(res.status, data.error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export interface MatchStateResponse {
  match: MatchMeta;
  state: MatchSnapshot;
  recentBalls: BallEvent[];
  lastSeq: number;
  openOver: OpenOverInfo;
  summaries: SummaryItem[];
}

export const api = {
  signup(payload: { email: string; password: string; name: string }) {
    return apiRequest<{ token: string; user: PublicUser }>('/api/auth/signup', {
      method: 'POST',
      body: payload,
    });
  },
  login(payload: { email: string; password: string }) {
    return apiRequest<{ token: string; user: PublicUser }>('/api/auth/login', {
      method: 'POST',
      body: payload,
    });
  },
  getState(matchId = 'demo') {
    return apiRequest<MatchStateResponse>(`/api/matches/${matchId}/state`);
  },
  getBallsSince(matchId: string, since: number) {
    return apiRequest<{ balls: BallEvent[] }>(
      `/api/matches/${matchId}/balls?since=${since}`
    );
  },
  getLeaderboard(matchId = 'demo') {
    return apiRequest<{ leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${matchId}/leaderboard`
    );
  },
  submitPrediction(
    matchId: string,
    token: string,
    payload: { innings: number; over: number; bucket: PredictionBucket }
  ) {
    return apiRequest<{ prediction: unknown }>(
      `/api/matches/${matchId}/predictions`,
      {
        method: 'POST',
        token,
        body: payload,
      }
    );
  },
  getChat(matchId = 'demo') {
    return apiRequest<{ messages: ChatMessageItem[] }>(
      `/api/matches/${matchId}/chat`
    );
  },
  sendChat(matchId: string, token: string, text: string) {
    return apiRequest<{ message: ChatMessageItem }>(
      `/api/matches/${matchId}/chat`,
      {
        method: 'POST',
        token,
        body: { text },
      }
    );
  },
  askMatch(matchId: string, token: string, question: string) {
    return apiRequest<{ answer: string; intent?: string }>(
      `/api/matches/${matchId}/ask`,
      {
        method: 'POST',
        token,
        body: { question },
      }
    );
  },
  simulate(
    matchId: string,
    token: string,
    action: 'pause' | 'resume' | 'ball' | 'restart'
  ) {
    return apiRequest<{ action: string }>(
      `/api/matches/${matchId}/simulate`,
      {
        method: 'POST',
        token,
        body: { action },
      }
    );
  },
};
