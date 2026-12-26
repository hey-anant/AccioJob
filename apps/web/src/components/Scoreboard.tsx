import type { MatchSnapshot } from '@krikbuzz/shared';
import { useMatchStore } from '../store/useMatchStore';

export function StickyMobileScore({ snapshot }: { snapshot: MatchSnapshot }) {
  const inn = snapshot.innings[snapshot.currentInnings - 1]!;
  const status = useMatchStore((s) => s.connectionStatus);

  return (
    <div className="sticky top-0 z-20 lg:hidden bg-[var(--surface)]/95 backdrop-blur border-b border-[var(--border)] px-3 py-2 flex items-center justify-between gap-2">
      <div className="flex items-baseline gap-2 min-w-0">
        <span className="font-semibold text-xs uppercase tracking-wider text-[var(--muted)]">
          {inn.battingTeamShort}
        </span>
        <span className="font-score text-2xl font-bold leading-none">
          {inn.runs}/{inn.wickets}
        </span>
        <span className="font-score text-base text-[var(--muted)]">
          ({inn.oversText}/{snapshot.match.oversPerInnings})
        </span>
      </div>
      <div className="flex items-center gap-2 text-xs">
        {inn.target !== null && inn.requiredRuns !== null && !inn.completed ? (
          <span className="font-medium text-[var(--accent)]">
            Need {inn.requiredRuns} ({inn.ballsRemaining})
          </span>
        ) : (
          <span className="text-[var(--muted)]">CRR {inn.runRate.toFixed(2)}</span>
        )}
        <span
          aria-label={`Status ${status}`}
          className={`w-2 h-2 rounded-full ${
            status === 'live'
              ? 'bg-[var(--accent)]'
              : status === 'reconnecting'
              ? 'bg-[var(--extra)]'
              : 'bg-[var(--wicket)]'
          }`}
        />
      </div>
    </div>
  );
}

export function Scoreboard({ snapshot }: { snapshot: MatchSnapshot }) {
  const inn1 = snapshot.innings[0];
  const inn2 = snapshot.innings[1];
  const active = snapshot.innings[snapshot.currentInnings - 1]!;
  const strikerStats = active.striker ? active.batters[active.striker] : null;
  const nonStrikerStats = active.nonStriker ? active.batters[active.nonStriker] : null;
  const bowlerStats = active.currentBowler ? active.bowlers[active.currentBowler] : null;

  return (
    <section
      aria-label="Live scoreboard"
      className="rounded-[20px] bg-[var(--surface)] border border-[var(--border)] p-4 sm:p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-[var(--muted)] font-medium">
            <span>
              Innings {active.inningsNumber} · {active.battingTeamName}
            </span>
            {snapshot.match.paused && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-[var(--extra)] text-[10px]">
                PAUSED
              </span>
            )}
          </div>
          <div className="mt-1 flex items-baseline gap-3">
            <span className="font-score text-7xl sm:text-[112px] font-extrabold leading-none tracking-tight">
              {active.runs}/{active.wickets}
            </span>
            <span className="font-score text-2xl sm:text-3xl font-semibold text-[var(--muted)]">
              ({active.oversText} / {snapshot.match.oversPerInnings} ov)
            </span>
          </div>
        </div>

        <div className="text-right shrink-0">
          <div className="text-xs text-[var(--muted)] uppercase tracking-wider">CRR</div>
          <div className="font-score text-2xl font-bold">{active.runRate.toFixed(2)}</div>
          {active.inningsNumber === 2 && active.requiredRunRate !== null && (
            <div className="mt-1">
              <span className="text-xs text-[var(--muted)]">RRR </span>
              <span className="font-score text-lg font-bold text-[var(--accent)]">
                {active.requiredRunRate.toFixed(2)}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* First innings summary / target / result */}
      <div className="mt-3 pt-3 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
        {snapshot.resultText ? (
          <p className="font-semibold text-[var(--accent)]">{snapshot.resultText}</p>
        ) : active.inningsNumber === 2 && active.target !== null ? (
          <p className="font-score text-xl sm:text-2xl font-bold">
            Target <span className="font-score text-base font-bold">{active.target}</span> ·{' '}
            <span className="text-[var(--accent)] font-semibold">
              {active.battingTeamShort} need {active.requiredRuns} runs in {active.ballsRemaining}{' '}
              balls
            </span>
          </p>
        ) : (
          <p className="text-[var(--muted)]">
            {inn1.battingTeamShort} batting first · {inn2.battingTeamShort} to chase
          </p>
        )}

        {active.inningsNumber === 2 && (
          <span className="text-xs text-[var(--muted)] font-score">
            {inn1.battingTeamShort} {inn1.runs}/{inn1.wickets} ({inn1.oversText})
          </span>
        )}
      </div>

      {active.inningsNumber === 2 && active.target !== null && (
        <div
          role="progressbar"
          aria-label="Chase progress"
          aria-valuemin={0}
          aria-valuemax={active.target}
          aria-valuenow={Math.min(active.runs, active.target)}
          className="mt-3 h-2 rounded-full bg-[var(--surface-elevated)] overflow-hidden"
        >
          <div
            className="h-full rounded-full bg-[var(--accent)]"
            style={{ width: `${Math.min(100, (active.runs / active.target) * 100)}%` }}
          />
        </div>
      )}

      {/* Crease batters & current bowler */}
      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs sm:text-sm">
        <div className="rounded-lg bg-[var(--bg)]/70 border border-[var(--border)] px-3 py-2 space-y-1">
          <div className="flex items-center justify-between">
            <span className="font-medium truncate">
              {active.striker ?? '—'}{' '}
              <span className="text-[var(--accent)]" aria-label="on strike">
                *
              </span>
            </span>
            <span className="font-score text-base font-semibold">
              {strikerStats ? `${strikerStats.runs} (${strikerStats.balls})` : '0 (0)'}
            </span>
          </div>
          <div className="flex items-center justify-between text-[var(--muted)]">
            <span className="truncate">{active.nonStriker ?? '—'}</span>
            <span className="font-score text-base">
              {nonStrikerStats ? `${nonStrikerStats.runs} (${nonStrikerStats.balls})` : '0 (0)'}
            </span>
          </div>
        </div>

        <div className="rounded-lg bg-[var(--bg)]/70 border border-[var(--border)] px-3 py-2 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="font-medium truncate">
              {active.currentBowler ?? 'Opening Bowler'}
            </span>
            <span className="font-score text-base font-semibold">
              {bowlerStats
                ? `${bowlerStats.wickets}-${bowlerStats.runsConceded} (${bowlerStats.oversText})`
                : '0-0 (0.0)'}
            </span>
          </div>
          <div className="text-xs text-[var(--muted)] mt-1 flex items-center justify-between">
            <span>
              {active.partnership
                ? `P'ship ${active.partnership.runs} (${active.partnership.balls})`
                : 'New partnership'}
            </span>
            {active.lastWicket && (
              <span className="text-[var(--wicket)] truncate ml-2">
                Last: {active.lastWicket.batter.split(' ')[0]} {active.lastWicket.runs}
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
