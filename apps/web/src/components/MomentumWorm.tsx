import type { MatchSnapshot } from '@krikbuzz/shared';

interface MomentumWormProps {
  snapshot: MatchSnapshot;
  onSelectOver: (innings: number, over: number) => void;
}

export function MomentumWorm({ snapshot, onSelectOver }: MomentumWormProps) {
  const inn1Overs = snapshot.innings[0].overSummaries;
  const inn2Overs = snapshot.innings[1].overSummaries;
  const totalOvers = snapshot.match.oversPerInnings;

  if (inn1Overs.length === 0 && inn2Overs.length === 0) {
    return null;
  }

  const maxRuns = Math.max(
    12,
    ...inn1Overs.map((o) => o.runs),
    ...inn2Overs.map((o) => o.runs)
  );

  const width = 320;
  const height = 84;
  const padX = 18;
  const padY = 14;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const xForOver = (over: number) =>
    totalOvers <= 1 ? padX + innerW / 2 : padX + ((over - 1) / (totalOvers - 1)) * innerW;
  const yForRuns = (runs: number) => padY + innerH - (runs / maxRuns) * innerH;

  const buildPath = (overs: typeof inn1Overs) =>
    overs
      .map((o, idx) => `${idx === 0 ? 'M' : 'L'} ${xForOver(o.over).toFixed(1)} ${yForRuns(o.runs).toFixed(1)}`)
      .join(' ');

  return (
    <section
      aria-label="Momentum worm — runs per over"
      className="rounded-xl bg-[var(--surface)] border border-[var(--border)] px-3 sm:px-4 py-3"
    >
      <div className="flex items-center justify-between text-xs mb-1.5">
        <span className="font-medium uppercase tracking-wider text-[var(--muted)]">
          Momentum Worm (Runs / Over)
        </span>
        <div className="flex items-center gap-3 text-[11px]">
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-0.5 bg-[var(--accent)] inline-block" />
            {snapshot.innings[0].battingTeamShort}
          </span>
          {inn2Overs.length > 0 && (
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-0.5 bg-[var(--boundary)] inline-block" />
              {snapshot.innings[1].battingTeamShort}
            </span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-20 overflow-visible"
        role="img"
        aria-label="Runs per over chart; select a point to jump to that over"
      >
        {/* Baseline */}
        <line
          x1={padX}
          y1={height - padY}
          x2={width - padX}
          y2={height - padY}
          stroke="var(--border)"
          strokeWidth="1"
        />

        {inn1Overs.length > 1 && (
          <path
            d={buildPath(inn1Overs)}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="2"
            strokeLinecap="round"
          />
        )}
        {inn2Overs.length > 1 && (
          <path
            d={buildPath(inn2Overs)}
            fill="none"
            stroke="var(--boundary)"
            strokeWidth="2"
            strokeLinecap="round"
          />
        )}

        {inn1Overs.map((o) => (
          <g key={`1-${o.over}`}>
            <circle
              cx={xForOver(o.over)}
              cy={yForRuns(o.runs)}
              r={5}
              fill="var(--accent)"
              className="cursor-pointer"
              tabIndex={0}
              role="button"
              aria-label={`Innings 1 Over ${o.over}: ${o.runs} runs. Jump to over`}
              onClick={() => onSelectOver(1, o.over)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectOver(1, o.over);
                }
              }}
            />
          </g>
        ))}

        {inn2Overs.map((o) => (
          <g key={`2-${o.over}`}>
            <circle
              cx={xForOver(o.over)}
              cy={yForRuns(o.runs)}
              r={5}
              fill="var(--boundary)"
              className="cursor-pointer"
              tabIndex={0}
              role="button"
              aria-label={`Innings 2 Over ${o.over}: ${o.runs} runs. Jump to over`}
              onClick={() => onSelectOver(2, o.over)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectOver(2, o.over);
                }
              }}
            />
          </g>
        ))}
      </svg>
    </section>
  );
}
