import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BallEvent, MatchSnapshot } from '@krikbuzz/shared';
import { AuthModal } from './components/AuthModal';
import { AskPanel } from './components/AskPanel';
import { BallFeed } from './components/BallFeed';
import { BottomNav } from './components/BottomNav';
import { ChatPanel } from './components/ChatPanel';
import { Header } from './components/Header';
import { MomentumWorm } from './components/MomentumWorm';
import { OverRail } from './components/OverRail';
import { PredictPanel } from './components/PredictPanel';
import { PushAlertButton } from './components/PushAlertButton';
import { ScorecardTable } from './components/ScorecardTable';
import { Scoreboard, StickyMobileScore } from './components/Scoreboard';
import { VoiceAskButton } from './components/VoiceAskButton';
import { api } from './lib/api';
import { MatchWsClient } from './lib/wsClient';
import { useMatchStore } from './store/useMatchStore';

const MATCH_ID = 'demo';

function LoadingSkeleton() {
  return (
    <div className="mx-auto max-w-7xl px-3 sm:px-6 py-4 grid grid-cols-1 lg:grid-cols-12 gap-4 animate-pulse">
      <div className="lg:col-span-5 space-y-4">
        <div className="h-48 rounded-xl bg-[var(--surface)] border border-[var(--border)]" />
        <div className="h-24 rounded-xl bg-[var(--surface)] border border-[var(--border)]" />
        <div className="h-80 rounded-xl bg-[var(--surface)] border border-[var(--border)]" />
      </div>
      <div className="hidden lg:block lg:col-span-4 space-y-4">
        <div className="h-52 rounded-xl bg-[var(--surface)] border border-[var(--border)]" />
        <div className="h-64 rounded-xl bg-[var(--surface)] border border-[var(--border)]" />
      </div>
      <div className="hidden lg:block lg:col-span-3 space-y-4">
        <div className="h-80 rounded-xl bg-[var(--surface)] border border-[var(--border)]" />
        <div className="h-56 rounded-xl bg-[var(--surface)] border border-[var(--border)]" />
      </div>
    </div>
  );
}

export default function App() {
  const {
    theme,
    mobileTab,
    setMobileTab,
    snapshot,
    connectionStatus,
    lastUpdatedAt,
    hydrateState,
    setLeaderboard,
    setChatMessages,
  } = useMatchStore();

  const [jumpTarget, setJumpTarget] = useState<{
    innings: number;
    over: number;
    nonce: number;
  } | null>(null);
  const [desktopMainView, setDesktopMainView] = useState<'feed' | 'table'>('feed');

  // Apply light/dark root class
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'light') {
      root.classList.add('theme-light');
    } else {
      root.classList.remove('theme-light');
    }
  }, [theme]);

  // Initial state + leaderboard + chat hydration
  const stateQuery = useQuery({
    queryKey: ['match-state', MATCH_ID],
    queryFn: async () => {
      const data = await api.getState(MATCH_ID);
      hydrateState({
        match: data.match,
        state: data.state,
        recentBalls: data.recentBalls,
        lastSeq: data.lastSeq,
        summaries: data.summaries,
      });
      return data;
    },
    retry: 2,
  });

  useEffect(() => {
    // Hydrate leaderboard & chat silently (non-fatal if endpoint unavailable in early phases)
    api
      .getLeaderboard(MATCH_ID)
      .then((res) => setLeaderboard(res.leaderboard))
      .catch(() => {});
    api
      .getChat(MATCH_ID)
      .then((res) => setChatMessages(res.messages))
      .catch(() => {});
  }, [setLeaderboard, setChatMessages]);

  // Hydrate offline cache if network fails before initial fetch
  useEffect(() => {
    if (stateQuery.isError && !snapshot) {
      try {
        const cached = localStorage.getItem('krikbuzz_offline_snapshot');
        if (cached) {
          const parsed = JSON.parse(cached) as {
            snapshot: MatchSnapshot;
            recentBalls: BallEvent[];
            savedAt: string;
          };
          hydrateState({
            match: parsed.snapshot.match,
            state: parsed.snapshot,
            recentBalls: parsed.recentBalls,
            lastSeq: parsed.snapshot.match.lastSeq,
          });
        }
      } catch {
        // Ignore
      }
    }
  }, [stateQuery.isError, snapshot, hydrateState]);

  // Start WebSocket client once initial state is fetched (or fallback after error)
  useEffect(() => {
    if (!stateQuery.isSuccess && !stateQuery.isError) return;
    const client = new MatchWsClient(MATCH_ID);
    client.start();
    return () => client.stop();
  }, [stateQuery.isSuccess, stateQuery.isError]);

  function handleSelectOver(innings: number, over: number) {
    setMobileTab('live');
    setDesktopMainView('feed');
    setJumpTarget({ innings, over, nonce: Date.now() });
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] pb-16 lg:pb-6">
      <Header matchId={MATCH_ID} pushButton={<PushAlertButton />} />

      {snapshot && <StickyMobileScore snapshot={snapshot} />}

      {connectionStatus === 'offline' && snapshot && lastUpdatedAt && (
        <div
          role="status"
          className="bg-[var(--surface)] border-b border-[var(--border)] px-4 py-1.5 text-center text-xs text-[var(--muted)]"
        >
          Showing cached offline scorecard · Last updated{' '}
          {new Date(lastUpdatedAt).toLocaleTimeString()}
        </div>
      )}

      {stateQuery.isLoading && !snapshot ? (
        <LoadingSkeleton />
      ) : stateQuery.isError && !snapshot ? (
        <main className="mx-auto max-w-md px-4 py-16 text-center space-y-4">
          <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-6">
            <h1 className="text-lg font-bold">Unable to load live match</h1>
            <p className="text-sm text-[var(--muted)] mt-1">
              Check your connection and retry to sync the floodlight feed.
            </p>
            <button
              type="button"
              onClick={() => void stateQuery.refetch()}
              className="mt-4 min-h-[44px] px-5 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-bold cursor-pointer"
            >
              Retry
            </button>
          </div>
        </main>
      ) : snapshot ? (
        <main className="mx-auto max-w-7xl px-3 sm:px-6 py-4">
          {/* Mobile layout: single active tab */}
          <div className="lg:hidden space-y-3">
            {mobileTab === 'live' && (
              <>
                <Scoreboard snapshot={snapshot} />
                <OverRail snapshot={snapshot} />
                <MomentumWorm snapshot={snapshot} onSelectOver={handleSelectOver} />
                <BallFeed jumpTarget={jumpTarget} />
              </>
            )}
            {mobileTab === 'predict' && (
              <PredictPanel matchId={MATCH_ID} snapshot={snapshot} />
            )}
            {mobileTab === 'chat' && <ChatPanel matchId={MATCH_ID} />}
            {mobileTab === 'ask' && (
              <AskPanel
                matchId={MATCH_ID}
                voiceButton={(onTranscript) => (
                  <VoiceAskButton onTranscript={onTranscript} />
                )}
              />
            )}
            {mobileTab === 'table' && <ScorecardTable snapshot={snapshot} />}
          </div>

          {/* Desktop layout: 3 columns */}
          <div className="hidden lg:grid lg:grid-cols-12 lg:gap-5 lg:items-start">
            <div className="lg:col-span-5 space-y-4">
              <Scoreboard snapshot={snapshot} />
              <OverRail snapshot={snapshot} />
              <MomentumWorm snapshot={snapshot} onSelectOver={handleSelectOver} />

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setDesktopMainView('feed')}
                  className={`min-h-[44px] px-4 rounded-lg text-xs font-semibold border cursor-pointer ${
                    desktopMainView === 'feed'
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                      : 'bg-[var(--surface)] text-[var(--text)] border-[var(--border)]'
                  }`}
                >
                  Live Feed
                </button>
                <button
                  type="button"
                  onClick={() => setDesktopMainView('table')}
                  className={`min-h-[44px] px-4 rounded-lg text-xs font-semibold border cursor-pointer ${
                    desktopMainView === 'table'
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                      : 'bg-[var(--surface)] text-[var(--text)] border-[var(--border)]'
                  }`}
                >
                  Scorecard Table
                </button>
              </div>

              {desktopMainView === 'feed' ? (
                <BallFeed jumpTarget={jumpTarget} />
              ) : (
                <ScorecardTable snapshot={snapshot} />
              )}
            </div>

            <div className="lg:col-span-4 space-y-4">
              <PredictPanel matchId={MATCH_ID} snapshot={snapshot} />
            </div>

            <div className="lg:col-span-3 space-y-4">
              <ChatPanel matchId={MATCH_ID} />
              <AskPanel
                matchId={MATCH_ID}
                voiceButton={(onTranscript) => (
                  <VoiceAskButton onTranscript={onTranscript} />
                )}
              />
            </div>
          </div>
        </main>
      ) : null}

      <BottomNav />
      <AuthModal />
    </div>
  );
}
