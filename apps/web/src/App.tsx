import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BallEvent, MatchSnapshot } from '@krikbuzz/shared';
import { AskPanel } from './components/AskPanel';
import { AuthModal } from './components/AuthModal';
import { BallFeed } from './components/BallFeed';
import { BottomNav } from './components/BottomNav';
import { ChatPanel } from './components/ChatPanel';
import { Header } from './components/Header';
import { ErrorRetryCard, LoadingSkeleton, OfflineBanner } from './components/MatchStatusViews';
import { MomentumWorm } from './components/MomentumWorm';
import { OverRail } from './components/OverRail';
import { PredictPanel } from './components/PredictPanel';
import { PushAlertButton } from './components/PushAlertButton';
import { ScorecardTable } from './components/ScorecardTable';
import { Scoreboard, StickyMobileScore } from './components/Scoreboard';
import { SideTabs } from './components/SideTabs';
import { VoiceAskButton } from './components/VoiceAskButton';
import { api } from './lib/api';
import { resync } from './lib/resync';
import { MatchWsClient } from './lib/wsClient';
import { useMatchStore } from './store/useMatchStore';

const MATCH_ID = 'demo';

export default function App() {
  const {
    theme,
    mobileTab,
    setMobileTab,
    snapshot,
    connectionStatus,
    lastUpdatedAt,
    hydrateState,
  } = useMatchStore();

  const [jumpTarget, setJumpTarget] = useState<{
    innings: number;
    over: number;
    nonce: number;
  } | null>(null);
  const [desktopMainView, setDesktopMainView] = useState<'feed' | 'table'>('feed');

  useEffect(() => {
    document.documentElement.classList.toggle('theme-dark', theme === 'dark');
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#0B1020' : '#F6F4EC');
  }, [theme]);

  const stateQuery = useQuery({
    queryKey: ['match-state', MATCH_ID],
    queryFn: async () => {
      const data = await api.getState(MATCH_ID);
      hydrateState(data);
      return data;
    },
    retry: 2,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    void resync(MATCH_ID);
  }, []);

  // Score my picks as soon as each over completes.
  useEffect(() => {
    useMatchStore.getState().settlePicks();
  }, [snapshot]);

  // Render one layout only, so panels, ids and announcements are never duplicated.
  const [desktop, setDesktop] = useState(() => window.matchMedia('(min-width: 1024px)').matches);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)');
    const update = () => setDesktop(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!stateQuery.isError || snapshot) return;
    try {
      const cached = localStorage.getItem('krikbuzz_offline_snapshot');
      if (!cached) return;
      const parsed = JSON.parse(cached) as {
        snapshot: MatchSnapshot;
        recentBalls: BallEvent[];
      };
      hydrateState({
        match: parsed.snapshot.match,
        state: parsed.snapshot,
        recentBalls: parsed.recentBalls,
        lastSeq: parsed.snapshot.match.lastSeq,
      });
    } catch {
      // Ignore invalid cache
    }
  }, [stateQuery.isError, snapshot, hydrateState]);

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
        <OfflineBanner lastUpdatedAt={lastUpdatedAt} />
      )}

      {stateQuery.isLoading && !snapshot ? (
        <LoadingSkeleton />
      ) : stateQuery.isError && !snapshot ? (
        <ErrorRetryCard onRetry={() => void stateQuery.refetch()} />
      ) : snapshot ? (
        <main className="mx-auto max-w-7xl px-3 sm:px-6 py-4">
          {!desktop && (
          <div className="space-y-3">
            {mobileTab === 'live' && (
              <>
                <Scoreboard snapshot={snapshot} />
                <OverRail snapshot={snapshot} />
                <MomentumWorm snapshot={snapshot} onSelectOver={handleSelectOver} />
                <BallFeed jumpTarget={jumpTarget} />
              </>
            )}
            {mobileTab === 'predict' && <PredictPanel matchId={MATCH_ID} snapshot={snapshot} />}
            {mobileTab === 'chat' && <ChatPanel matchId={MATCH_ID} />}
            {mobileTab === 'ask' && (
              <AskPanel
                matchId={MATCH_ID}
                voiceButton={(onTranscript) => <VoiceAskButton onTranscript={onTranscript} />}
              />
            )}
            {mobileTab === 'table' && <ScorecardTable snapshot={snapshot} />}
          </div>

          )}

          {desktop && (
          <div className="grid grid-cols-[minmax(0,1fr)_420px] gap-5 items-start">
            <div className="min-w-0 space-y-4">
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

            <div className="min-w-0 space-y-4">
              <PredictPanel matchId={MATCH_ID} snapshot={snapshot} />
              <SideTabs
                chat={<ChatPanel matchId={MATCH_ID} />}
                ask={
                  <AskPanel
                    matchId={MATCH_ID}
                    voiceButton={(onTranscript) => <VoiceAskButton onTranscript={onTranscript} />}
                  />
                }
              />
            </div>
          </div>
          )}
        </main>
      ) : null}

      <BottomNav />
      <AuthModal />
    </div>
  );
}
