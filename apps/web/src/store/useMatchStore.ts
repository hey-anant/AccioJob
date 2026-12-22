import { create } from 'zustand';
import {
  computeMatchState,
  stepMatchState,
  type BallEvent,
  type MatchMeta,
  type MatchSnapshot,
  type PublicUser,
} from '@krikbuzz/shared';

export type ConnectionStatus = 'live' | 'reconnecting' | 'offline';
export type ThemeMode = 'dark' | 'light';
export type MobileTab = 'live' | 'predict' | 'chat' | 'ask' | 'table';

export interface LeaderboardEntry {
  userId: string;
  name: string;
  points: number;
  correctCount: number;
  totalPredicted: number;
}

export interface ChatMessageItem {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface SummaryItem {
  id?: string;
  matchId: string;
  cycle: number;
  innings: number;
  highlights: string[];
  summaryText: string;
  createdAt?: string;
}

interface AuthStorage {
  token: string | null;
  user: PublicUser | null;
}

function loadSavedAuth(): AuthStorage {
  try {
    const raw = localStorage.getItem('krikbuzz_auth');
    if (!raw) return { token: null, user: null };
    return JSON.parse(raw) as AuthStorage;
  } catch {
    return { token: null, user: null };
  }
}

function loadSavedTheme(): ThemeMode {
  try {
    const t = localStorage.getItem('krikbuzz_theme');
    return t === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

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
}

const savedAuth = loadSavedAuth();
const savedTheme = loadSavedTheme();

function describeBallAnnouncement(ball: BallEvent): string {
  const overLabel = `Over ${ball.over - 1}.${ball.ballInOver}`;
  if (ball.isWicket) {
    return `${overLabel}: Wicket! ${ball.batter} is out, bowled by ${ball.bowler}.`;
  }
  if (ball.extraType !== 'none') {
    return `${overLabel}: ${ball.bowler} bowls ${ball.extraType}, ${ball.runsOffBat + ball.extraRuns} runs.`;
  }
  if (ball.runsOffBat === 4) {
    return `${overLabel}: Four runs by ${ball.batter} off ${ball.bowler}.`;
  }
  if (ball.runsOffBat === 6) {
    return `${overLabel}: Six runs by ${ball.batter} off ${ball.bowler}.`;
  }
  return `${overLabel}: ${ball.batter} scores ${ball.runsOffBat} ${ball.runsOffBat === 1 ? 'run' : 'runs'} off ${ball.bowler}.`;
}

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
  myPredictions: {},
  highlightedOverKey: null,

  setTheme: (theme) => {
    try {
      localStorage.setItem('krikbuzz_theme', theme);
    } catch {
      // Ignore storage errors
    }
    set({ theme });
  },

  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    get().setTheme(next);
  },

  setAuth: (token, user) => {
    try {
      localStorage.setItem('krikbuzz_auth', JSON.stringify({ token, user }));
    } catch {
      // Ignore
    }
    set({ token, user, authModalOpen: false, authPromptReason: null });
  },

  logout: () => {
    try {
      localStorage.removeItem('krikbuzz_auth');
    } catch {
      // Ignore
    }
    set({ token: null, user: null, myPredictions: {} });
  },

  openAuthModal: (reason) =>
    set({ authModalOpen: true, authPromptReason: reason ?? null }),

  closeAuthModal: () => set({ authModalOpen: false, authPromptReason: null }),

  setMobileTab: (tab) => set({ mobileTab: tab }),

  setConnectionStatus: (connectionStatus) => set({ connectionStatus }),

  hydrateState: ({ state, recentBalls, lastSeq, summaries }) => {
    const existing = get();
    // Preserve any newer balls already arrived via WS
    const mergedMap = new Map<number, BallEvent>();
    for (const b of recentBalls) mergedMap.set(b.seq, b);
    for (const b of existing.balls) {
      if (b.cycle === state.match.cycle) {
        mergedMap.set(b.seq, b);
      }
    }
    const sorted = Array.from(mergedMap.values()).sort((a, b) => a.seq - b.seq);
    const maxSeq = Math.max(lastSeq, existing.lastSeq, sorted[sorted.length - 1]?.seq ?? 0);

    try {
      localStorage.setItem(
        'krikbuzz_offline_snapshot',
        JSON.stringify({
          snapshot: state,
          recentBalls: sorted.slice(-18),
          savedAt: new Date().toISOString(),
        })
      );
    } catch {
      // Ignore storage limits
    }

    set({
      snapshot: state,
      balls: sorted,
      lastSeq: maxSeq,
      lastUpdatedAt: new Date().toISOString(),
      summaries: summaries ?? existing.summaries,
    });
  },

  applyLiveBall: (ball) => {
    const current = get();
    if (ball.seq <= current.lastSeq) return;

    let nextBalls: BallEvent[];
    let nextSnapshot: MatchSnapshot;

    if (!current.snapshot || ball.cycle !== current.snapshot.match.cycle) {
      // New cycle started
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
      nextBalls = [ball];
      nextSnapshot = computeMatchState(baseMeta, nextBalls);
    } else {
      nextBalls = [...current.balls, ball];
      // Clone deeply enough to keep pure reducer immutability for React re-renders
      const cloned: MatchSnapshot = structuredClone(current.snapshot);
      nextSnapshot = stepMatchState(cloned, ball);
    }

    const updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(
        'krikbuzz_offline_snapshot',
        JSON.stringify({
          snapshot: nextSnapshot,
          recentBalls: nextBalls.slice(-18),
          savedAt: updatedAt,
        })
      );
    } catch {
      // Ignore
    }

    set({
      snapshot: nextSnapshot,
      balls: nextBalls,
      lastSeq: ball.seq,
      lastUpdatedAt: updatedAt,
      liveAnnouncement: describeBallAnnouncement(ball),
      summaries:
        current.snapshot && ball.cycle !== current.snapshot.match.cycle
          ? []
          : current.summaries,
      myPredictions:
        current.snapshot && ball.cycle !== current.snapshot.match.cycle
          ? {}
          : current.myPredictions,
    });
  },

  applyCommentary: (ballSeq, commentary) => {
    set((s) => ({
      balls: s.balls.map((b) => (b.seq === ballSeq ? { ...b, commentary } : b)),
    }));
  },

  applyResetState: (_match, state) => {
    set({
      snapshot: state,
      balls: [],
      lastSeq: Math.max(get().lastSeq, state.match.lastSeq),
      summaries: [],
      myPredictions: {},
      lastUpdatedAt: new Date().toISOString(),
    });
  },

  applyMatchStatus: (match) => {
    set((s) =>
      s.snapshot
        ? { snapshot: { ...s.snapshot, match: { ...s.snapshot.match, ...match } } }
        : s
    );
  },

  setLeaderboard: (leaderboard) => set({ leaderboard }),

  setChatMessages: (chatMessages) => set({ chatMessages }),

  addChatMessage: (message) =>
    set((s) => {
      if (s.chatMessages.some((m) => m.id === message.id)) return s;
      return { chatMessages: [...s.chatMessages.slice(-99), message] };
    }),

  addSummary: (summary) =>
    set((s) => {
      const filtered = s.summaries.filter(
        (x) => !(x.cycle === summary.cycle && x.innings === summary.innings)
      );
      return { summaries: [...filtered, summary].sort((a, b) => a.innings - b.innings) };
    }),

  recordMyPrediction: (key, bucket) =>
    set((s) => ({
      myPredictions: {
        ...s.myPredictions,
        [key]: { bucket, points: null },
      },
    })),

  setHighlightedOverKey: (highlightedOverKey) => set({ highlightedOverKey }),
}));
