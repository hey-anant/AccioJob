import { create } from 'zustand';
import {
  computeMatchState,
  stepMatchState,
  scorePredictionBucket,
  type PredictionBucket,
  type BallEvent,
  type MatchMeta,
  type MatchSnapshot,
  type PublicUser,
} from '@krikbuzz/shared';
import {
  describeBallAnnouncement,
  loadSavedAuth,
  loadSavedTheme,
  saveAuthStorage,
  saveOfflineSnapshot,
  saveThemeStorage,
} from './storage';
import type {
  ChatMessageItem,
  ConnectionStatus,
  LeaderboardEntry,
  MobileTab,
  SummaryItem,
  ThemeMode,
} from './types';

export type {
  ChatMessageItem,
  ConnectionStatus,
  LeaderboardEntry,
  MobileTab,
  SummaryItem,
  ThemeMode,
} from './types';

interface MatchStoreState {
  theme: ThemeMode;
  token: string | null;
  user: PublicUser | null;
  authModalOpen: boolean;
  authPromptReason: string | null;
  mobileTab: MobileTab;
  connectionStatus: ConnectionStatus;
  snapshot: MatchSnapshot | null;
  balls: BallEvent[];
  lastSeq: number;
  lastUpdatedAt: string | null;
  liveAnnouncement: string;
  leaderboard: LeaderboardEntry[];
  chatMessages: ChatMessageItem[];
  summaries: SummaryItem[];
  myPredictions: Record<string, { bucket: string; points: number | null }>;
  highlightedOverKey: string | null;
  panelError: boolean;

  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setAuth: (token: string, user: PublicUser) => void;
  logout: () => void;
  openAuthModal: (reason?: string) => void;
  closeAuthModal: () => void;
  setMobileTab: (tab: MobileTab) => void;
  setConnectionStatus: (status: ConnectionStatus) => void;
  hydrateState: (payload: {
    match: MatchMeta;
    state: MatchSnapshot;
    recentBalls: BallEvent[];
    lastSeq: number;
    summaries?: SummaryItem[];
  }) => void;
  applyLiveBall: (ball: BallEvent) => void;
  applyCommentary: (ballSeq: number, commentary: string) => void;
  applyResetState: (match: MatchMeta, state: MatchSnapshot) => void;
  applyMatchStatus: (match: MatchMeta) => void;
  setLeaderboard: (entries: LeaderboardEntry[]) => void;
  setChatMessages: (messages: ChatMessageItem[]) => void;
  addChatMessage: (message: ChatMessageItem) => void;
  addSummary: (summary: SummaryItem) => void;
  recordMyPrediction: (key: string, bucket: string) => void;
  setHighlightedOverKey: (key: string | null) => void;
  settlePicks: () => void;
}

type Picks = Record<string, { bucket: string; points: number | null }>;
const picksKey = (userId: string) => `krikbuzz_picks_${userId}`;

function loadPicks(userId?: string): Picks {
  try {
    return userId ? (JSON.parse(localStorage.getItem(picksKey(userId)) ?? '{}') as Picks) : {};
  } catch {
    return {};
  }
}

function savePicks(userId: string | undefined, picks: Picks): void {
  try {
    const recent = Object.fromEntries(Object.entries(picks).slice(-20));
    if (userId) localStorage.setItem(picksKey(userId), JSON.stringify(recent));
  } catch {
    // Storage full or blocked: picks stay in memory
  }
}

const savedAuth = loadSavedAuth();
const savedTheme = loadSavedTheme();

export const useMatchStore = create<MatchStoreState>((set, get) => ({
  theme: savedTheme,
  token: savedAuth.token,
  user: savedAuth.user,
  authModalOpen: false,
  authPromptReason: null,
  mobileTab: 'live',
  connectionStatus: 'offline',
  snapshot: null,
  balls: [],
  lastSeq: 0,
  lastUpdatedAt: null,
  liveAnnouncement: '',
  leaderboard: [],
  chatMessages: [],
  summaries: [],
  myPredictions: loadPicks(savedAuth.user?.id),
  highlightedOverKey: null,
  panelError: false,

  setTheme: (theme) => {
    saveThemeStorage(theme);
    set({ theme });
  },

  toggleTheme: () => get().setTheme(get().theme === 'dark' ? 'light' : 'dark'),

  setAuth: (token, user) => {
    saveAuthStorage({ token, user });
    set({ token, user, authModalOpen: false, authPromptReason: null, myPredictions: loadPicks(user.id) });
  },

  logout: () => {
    saveAuthStorage(null);
    set({ token: null, user: null, myPredictions: {} });
  },

  openAuthModal: (reason) => set({ authModalOpen: true, authPromptReason: reason ?? null }),
  closeAuthModal: () => set({ authModalOpen: false, authPromptReason: null }),
  setMobileTab: (mobileTab) => set({ mobileTab }),
  setConnectionStatus: (connectionStatus) => set({ connectionStatus }),

  hydrateState: ({ state, recentBalls, lastSeq, summaries }) => {
    const existing = get();
    const mergedMap = new Map<number, BallEvent>();
    for (const b of recentBalls) mergedMap.set(b.seq, b);
    for (const b of existing.balls) {
      if (b.cycle === state.match.cycle) mergedMap.set(b.seq, b);
    }

    const sorted = Array.from(mergedMap.values()).sort((a, b) => a.seq - b.seq);
    const maxSeq = Math.max(lastSeq, existing.lastSeq, sorted[sorted.length - 1]?.seq ?? 0);
    const savedAt = new Date().toISOString();
    saveOfflineSnapshot(state, sorted, savedAt);

    set({
      snapshot: state,
      balls: sorted,
      lastSeq: maxSeq,
      lastUpdatedAt: savedAt,
      summaries: summaries ?? existing.summaries,
    });
  },

  applyLiveBall: (ball) => {
    const current = get();
    if (ball.seq <= current.lastSeq) return;

    const isNewCycle = !current.snapshot || ball.cycle !== current.snapshot.match.cycle;
    const baseMeta: MatchMeta = current.snapshot
      ? { ...current.snapshot.match, cycle: ball.cycle, lastSeq: ball.seq, status: 'live' }
      : {
          id: ball.matchId,
          title: 'Night Floodlight Cup',
          teamAName: 'Mumbai Mariners',
          teamAShort: 'MM',
          teamBName: 'Bengaluru Blazers',
          teamBShort: 'BB',
          oversPerInnings: 5,
          status: 'live',
          cycle: ball.cycle,
          lastSeq: ball.seq,
          paused: false,
        };

    const nextBalls = isNewCycle ? [ball] : [...current.balls, ball];
    const nextSnapshot = isNewCycle
      ? computeMatchState(baseMeta, nextBalls)
      : stepMatchState(structuredClone(current.snapshot!), ball);

    const updatedAt = new Date().toISOString();
    saveOfflineSnapshot(nextSnapshot, nextBalls, updatedAt);

    set({
      snapshot: nextSnapshot,
      balls: nextBalls,
      lastSeq: ball.seq,
      lastUpdatedAt: updatedAt,
      liveAnnouncement: describeBallAnnouncement(ball),
      summaries: isNewCycle ? [] : current.summaries,
    });
  },

  applyCommentary: (ballSeq, commentary) =>
    set((s) => ({
      balls: s.balls.map((b) => (b.seq === ballSeq ? { ...b, commentary } : b)),
    })),

  applyResetState: (_match, state) =>
    set({
      snapshot: state,
      balls: [],
      lastSeq: Math.max(get().lastSeq, state.match.lastSeq),
      summaries: [],
      lastUpdatedAt: new Date().toISOString(),
    }),

  applyMatchStatus: (match) =>
    set((s) =>
      s.snapshot ? { snapshot: { ...s.snapshot, match: { ...s.snapshot.match, ...match } } } : s
    ),

  setLeaderboard: (leaderboard) => set({ leaderboard }),
  setChatMessages: (chatMessages) => set({ chatMessages }),

  addChatMessage: (message) =>
    set((s) =>
      s.chatMessages.some((m) => m.id === message.id)
        ? s
        : { chatMessages: [...s.chatMessages.slice(-99), message] }
    ),

  addSummary: (summary) =>
    set((s) => {
      const rest = s.summaries.filter(
        (x) => !(x.cycle === summary.cycle && x.innings === summary.innings)
      );
      return { summaries: [...rest, summary].sort((a, b) => a.innings - b.innings) };
    }),

  recordMyPrediction: (key, bucket) =>
    set((s) => {
      const myPredictions = { ...s.myPredictions, [key]: { bucket, points: null } };
      savePicks(s.user?.id, myPredictions);
      return { myPredictions };
    }),

  settlePicks: () =>
    set((s) => {
      if (!s.snapshot) return s;
      const myPredictions = { ...s.myPredictions };
      let changed = false;
      for (const inn of s.snapshot.innings) {
        for (const over of inn.overSummaries) {
          const key = `${s.snapshot.match.cycle}-${inn.inningsNumber}-${over.over}`;
          const pick = myPredictions[key];
          if (!over.completed || !pick || pick.points !== null) continue;
          myPredictions[key] = {
            ...pick,
            points: scorePredictionBucket(pick.bucket as PredictionBucket, over.runs),
          };
          changed = true;
        }
      }
      if (!changed) return s;
      savePicks(s.user?.id, myPredictions);
      return { myPredictions };
    }),

  setHighlightedOverKey: (highlightedOverKey) => set({ highlightedOverKey }),
}));
