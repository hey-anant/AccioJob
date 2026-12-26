import { useEffect, useState } from 'react';
import type { BallEvent, MatchSnapshot } from '@krikbuzz/shared';

function ballChipText(ball: BallEvent): string {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') return `${ball.extraRuns}Wd`;
  if (ball.extraType === 'noball') {
    const bat = ball.runsOffBat > 0 ? `+${ball.runsOffBat}` : '';
    return `Nb${bat}`;
  }
  if (ball.extraType === 'bye') return `${ball.extraRuns}B`;
  if (ball.extraType === 'legbye') return `${ball.extraRuns}Lb`;
  return String(ball.runsOffBat);
}

export function OverRail({ snapshot }: { snapshot: MatchSnapshot }) {
  const { over, balls, legalCount } = snapshot.currentOverRail;
  const lastBall = balls[balls.length - 1];
  const [pulseKey, setPulseKey] = useState<string>('');
  const [pulseKind, setPulseKind] = useState<'boundary' | 'wicket' | null>(null);

  useEffect(() => {
    if (!lastBall) return;
    if (lastBall.isWicket) {
      setPulseKind('wicket');
      setPulseKey(`${lastBall.seq}-w`);
    } else if (lastBall.runsOffBat === 4 || lastBall.runsOffBat === 6) {
      setPulseKind('boundary');
      setPulseKey(`${lastBall.seq}-b`);
    } else {
      setPulseKind(null);
    }
  }, [lastBall?.seq]);

  // Group deliveries into 6 legal slots with any wides/noballs attached as extra pips
  const slots: Array<{ legal: BallEvent | null; extras: BallEvent[] }> = Array.from(
    { length: 6 },
    () => ({ legal: null, extras: [] })
  );

  let slotIndex = 0;
  for (const ball of balls) {
    const target = Math.min(5, slotIndex);
    if (ball.legalBall) {
      slots[target]!.legal = ball;
      slotIndex += 1;
    } else {
      slots[target]!.extras.push(ball);
    }
  }

  const overRuns = balls.reduce((sum, b) => sum + b.runsOffBat + b.extraRuns, 0);

  return (
    <section
      aria-label={`Over ${over} rail`}
      key={pulseKey || 'rail'}
      className={`relative overflow-hidden rounded-[20px] bg-[var(--surface)] border px-3 sm:px-4 py-3 transition-colors ${
        pulseKind === 'wicket'
          ? 'border-[var(--wicket)] animate-wicket-flash'
          : 'border-[var(--border)]'
      }`}
    >
      {pulseKind === 'boundary' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-[var(--boundary)]/30 to-transparent animate-boundary-sweep"
        />
      )}

      <div className="flex items-center justify-between text-xs text-[var(--muted)] mb-2">
        <span className="font-medium uppercase tracking-wider">
          Over {over} · {legalCount}/6 balls
        </span>
        <span className="font-score text-sm font-bold text-[var(--text)]">
          {overRuns} {overRuns === 1 ? 'run' : 'runs'} this over
        </span>
      </div>

      <div className="grid grid-cols-6 gap-1.5 sm:gap-2">
        {slots.map((slot, idx) => {
          const b = slot.legal;
          const isBoundary = b && (b.runsOffBat === 4 || b.runsOffBat === 6);
          const isWicket = b?.isWicket;
          const isDot = b && !b.isWicket && b.runsOffBat === 0 && b.extraRuns === 0;

          return (
            <div key={idx} className="flex flex-col items-center gap-1">
              <div
                className={`w-11 h-11 sm:w-14 sm:h-14 rounded-full border-2 flex items-center justify-center font-score text-lg sm:text-xl font-bold transition-colors ${
                  !b
                    ? 'border-dashed border-[var(--border)] bg-[var(--bg)]/40 text-[var(--muted)]/50'
                    : isWicket
                    ? 'border-[var(--wicket)] bg-[var(--wicket)] text-[var(--surface)]'
                    : isBoundary
                    ? 'border-[var(--boundary)] bg-[var(--boundary)] text-[var(--surface)]'
                    : isDot
                    ? 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)]'
                    : 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                }`}
                aria-label={b ? `Ball ${idx + 1}: ${ballChipText(b)}` : `Ball ${idx + 1}: pending`}
              >
                {b ? ballChipText(b) : '·'}
              </div>

              {slot.extras.length > 0 && (
                <div className="flex flex-wrap justify-center gap-0.5">
                  {slot.extras.map((ex) => (
                    <span
                      key={ex.seq}
                      title={`${ex.extraType} (${ex.extraRuns + ex.runsOffBat} runs)`}
                      className={`px-1 rounded text-[10px] font-score font-bold leading-tight border ${
                        ex.isWicket
                          ? 'border-[var(--wicket)] text-[var(--wicket)] bg-[var(--wicket)]/15'
                          : 'border-[var(--extra)] text-[var(--extra)] bg-amber-500/15'
                      }`}
                    >
                      {ballChipText(ex)}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
