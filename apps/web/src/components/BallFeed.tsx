import { useEffect, useRef, useState } from 'react';
import type { BallEvent } from '@krikbuzz/shared';
import { useMatchStore, type SummaryItem } from '../store/useMatchStore';

function badgeStyle(ball: BallEvent): string {
  if (ball.isWicket) {
    return 'bg-[var(--wicket)]/20 text-[var(--wicket)] border-[var(--wicket)]';
  }
  if (ball.runsOffBat === 4 || ball.runsOffBat === 6) {
    return 'bg-[var(--boundary)]/20 text-[var(--boundary)] border-[var(--boundary)]';
  }
  if (ball.extraType !== 'none') {
    return 'bg-amber-500/15 text-[var(--extra)] border-[var(--extra)]';
  }
  if (ball.runsOffBat === 0) {
    return 'bg-[var(--bg)] text-[var(--muted)] border-[var(--border)]';
  }
  return 'bg-[var(--accent)]/15 text-[var(--accent)] border-[var(--accent)]/40';
}

function shortLabel(ball: BallEvent): string {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') return `${ball.extraRuns}Wd`;
  if (ball.extraType === 'noball') return `Nb${ball.runsOffBat > 0 ? `+${ball.runsOffBat}` : ''}`;
  if (ball.extraType === 'bye') return `${ball.extraRuns}B`;
  if (ball.extraType === 'legbye') return `${ball.extraRuns}Lb`;
  return String(ball.runsOffBat);
}

interface BallFeedProps {
  jumpTarget: { innings: number; over: number; nonce: number } | null;
}

export function BallFeed({ jumpTarget }: BallFeedProps) {
  const { balls, summaries, liveAnnouncement, highlightedOverKey, setHighlightedOverKey } =
    useMatchStore();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const prevLenRef = useRef(balls.length);

  function checkAtBottom(el: HTMLDivElement): boolean {
    return el.scrollHeight - el.scrollTop - el.clientHeight < 64;
  }

  function scrollToBottom(behavior: ScrollBehavior = 'smooth') {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    setIsAtBottom(true);
    setPendingCount(0);
  }

  useEffect(() => {
    const added = balls.length - prevLenRef.current;
    prevLenRef.current = balls.length;
    if (added <= 0) return;

    const el = scrollRef.current;
    if (!el) return;

    if (isAtBottom) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      setPendingCount(0);
    } else {
      setPendingCount((c) => c + added);
    }
  }, [balls.length, isAtBottom]);

  useEffect(() => {
    if (!jumpTarget) return;
    const key = `${jumpTarget.innings}-${jumpTarget.over}`;
    const el = scrollRef.current?.querySelector(`[data-over="${key}"]`) as HTMLElement | null;
    if (el) {
      setIsAtBottom(false);
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedOverKey(key);
      const t = window.setTimeout(() => setHighlightedOverKey(null), 1800);
      return () => window.clearTimeout(t);
    }
  }, [jumpTarget, setHighlightedOverKey]);

  const summaryByKey = new Map<string, SummaryItem>();
  for (const s of summaries) {
    summaryByKey.set(`${s.innings}`, s);
  }

  return (
    <section
      aria-label="Ball by ball commentary feed"
      className="relative rounded-xl bg-[var(--surface)] border border-[var(--border)] flex flex-col"
    >
      <div className="px-4 py-2.5 border-b border-[var(--border)] flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
          Ball-by-Ball Feed
        </h2>
        <span className="text-xs text-[var(--muted)] font-score">{balls.length} deliveries</span>
      </div>

      {/* Screen reader polite announcement */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      <div
        ref={scrollRef}
        onScroll={(e) => {
          const atBot = checkAtBottom(e.currentTarget);
          setIsAtBottom(atBot);
          if (atBot) setPendingCount(0);
        }}
        className="h-[340px] sm:h-[420px] overflow-y-auto px-3 sm:px-4 py-3 space-y-2"
      >
        {balls.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-sm text-[var(--muted)] py-8">
            <p className="font-medium text-[var(--text)]">Waiting for opening delivery</p>
            <p className="mt-1 text-xs">Balls arrive automatically every 2.5 seconds.</p>
          </div>
        ) : (
          balls.map((ball, idx) => {
            const overKey = `${ball.innings}-${ball.over}`;
            const prevBall = balls[idx - 1];
            const isFirstInOver =
              !prevBall || prevBall.over !== ball.over || prevBall.innings !== ball.innings;
            const isHighlighted = highlightedOverKey === overKey;
            const nextBall = balls[idx + 1];
            const inningsSummary =
              (!nextBall || nextBall.innings !== ball.innings) &&
              summaryByKey.get(`${ball.innings}`);

            return (
              <div key={ball.seq}>
                <div
                  data-over={isFirstInOver ? overKey : undefined}
                  className={`flex items-start gap-3 rounded-lg px-2.5 py-2 transition-colors ${
                    isHighlighted
                      ? 'bg-[var(--accent)]/15 ring-1 ring-[var(--accent)]'
                      : 'hover:bg-[var(--bg)]/50'
                  }`}
                >
                  <div className="flex flex-col items-center shrink-0 pt-0.5">
                    <span className="font-score text-xs text-[var(--muted)] mb-1">
                      I{ball.innings} · {ball.over - 1}.{ball.ballInOver}
                    </span>
                    <span
                      className={`w-10 h-8 rounded-md border flex items-center justify-center font-score text-sm font-bold ${badgeStyle(
                        ball
                      )}`}
                    >
                      {shortLabel(ball)}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="text-[var(--text)] leading-snug">
                      {ball.commentary ?? `${ball.bowler} to ${ball.batter}`}
                    </p>
                    <p className="text-[11px] text-[var(--muted)] mt-1">
                      {ball.bowler} → {ball.batter}
                    </p>
                  </div>
                </div>

                {inningsSummary && (
                  <div className="my-3 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 p-3 text-xs space-y-1.5">
                    <div className="font-semibold uppercase tracking-wider text-[var(--accent)]">
                      Innings {inningsSummary.innings} Highlights
                    </div>
                    <p className="text-[var(--text)]">{inningsSummary.summaryText}</p>
                    <ul className="list-disc pl-4 space-y-0.5 text-[var(--muted)]">
                      {inningsSummary.highlights.map((h, i) => (
                        <li key={i}>{h}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {pendingCount > 0 && !isAtBottom && (
        <button
          type="button"
          onClick={() => scrollToBottom('smooth')}
          className="absolute bottom-3 left-1/2 -translate-x-1/2 min-h-[44px] px-4 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-bold shadow-lg hover:opacity-95 cursor-pointer"
        >
          {pendingCount} new {pendingCount === 1 ? 'ball' : 'balls'} ↓
        </button>
      )}
    </section>
  );
}
