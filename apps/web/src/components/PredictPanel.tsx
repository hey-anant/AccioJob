import { useState } from 'react';
import type { MatchSnapshot, PredictionBucket } from '@krikbuzz/shared';
import { api, ApiError } from '../lib/api';
import { useMatchStore } from '../store/useMatchStore';

const BUCKETS: Array<{ id: PredictionBucket; label: string; hint: string }> = [
  { id: '0-5', label: '0–5', hint: 'Tight over' },
  { id: '6-10', label: '6–10', hint: 'Steady' },
  { id: '11+', label: '11+', hint: 'Big over' },
];

export function PredictPanel({
  matchId,
  snapshot,
}: {
  matchId: string;
  snapshot: MatchSnapshot;
}) {
  const { token, openAuthModal, leaderboard, myPredictions, recordMyPrediction } =
    useMatchStore();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const open = snapshot.openOver;
  const predKey = `${snapshot.match.cycle}-${open.innings}-${open.over}`;
  const existingPick = myPredictions[predKey];

  const settled = Object.entries(myPredictions)
    .filter(([, pick]) => pick.points !== null)
    .slice(-3)
    .reverse();

  async function handlePick(bucket: PredictionBucket) {
    setError(null);
    setFeedback(null);
    if (!token) {
      openAuthModal('Sign in to lock in your over prediction');
      return;
    }
    if (open.locked || existingPick || submitting) return;

    setSubmitting(true);
    try {
      await api.submitPrediction(matchId, token, {
        innings: open.innings,
        over: open.over,
        bucket,
      });
      recordMyPrediction(predKey, bucket);
      setFeedback(`Locked ${bucket} runs for Innings ${open.innings} Over ${open.over}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not submit prediction');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <section
        aria-label="Next over prediction"
        className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
              Predict Over Runs
            </h2>
            <p className="font-score text-xl font-bold mt-0.5">
              Innings {open.innings} · Over {open.over}
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
              open.locked
                ? 'bg-[var(--wicket)]/15 text-[var(--wicket)]'
                : 'bg-[var(--accent)]/15 text-[var(--accent)]'
            }`}
          >
            {open.locked
              ? 'Locked'
              : open.ballsRemainingToLock > 0
              ? `locks in ${open.ballsRemainingToLock} ${
                  open.ballsRemainingToLock === 1 ? 'ball' : 'balls'
                }`
              : 'locks on next ball'}
          </span>
        </div>

        <p className="text-xs text-[var(--muted)]">
          10 pts exact bucket · 3 pts adjacent bucket. Counts all runs including extras.
        </p>

        <div className="grid grid-cols-3 gap-2">
          {BUCKETS.map((b) => {
            const picked = existingPick?.bucket === b.id;
            const disabled = open.locked || Boolean(existingPick) || submitting;
            return (
              <button
                key={b.id}
                type="button"
                disabled={disabled}
                onClick={() => handlePick(b.id)}
                className={`min-h-[64px] rounded-xl border p-2 flex flex-col items-center justify-center transition cursor-pointer disabled:cursor-not-allowed ${
                  picked
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                    : 'bg-[var(--bg)] border-[var(--border)] hover:border-[var(--accent)] disabled:opacity-60'
                }`}
              >
                <span className="font-score text-2xl font-extrabold leading-none">
                  {b.label}
                </span>
                <span
                  className={`text-[11px] mt-1 ${
                    picked ? 'text-[var(--accent-ink)]/80' : 'text-[var(--muted)]'
                  }`}
                >
                  {b.hint}
                </span>
              </button>
            );
          })}
        </div>

        {settled.length > 0 && (
          <ul aria-label="Your recent picks" className="text-xs text-[var(--muted)] space-y-1">
            {settled.map(([key, pick]) => {
              const [cycle, innings, over] = key.split('-');
              return (
                <li key={key}>
                  Cycle {cycle}, innings {innings}, over {over}: you picked {pick.bucket}, +{pick.points} pts
                </li>
              );
            })}
          </ul>
        )}

        {feedback && (
          <p className="text-xs font-medium text-[var(--accent)]">{feedback}</p>
        )}
        {error && (
          <p role="alert" className="text-xs font-medium text-[var(--wicket)]">
            {error}
          </p>
        )}
      </section>

      <section
        aria-label="Prediction leaderboard"
        className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-4"
      >
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
            Leaderboard
          </h2>
          <span className="text-xs text-[var(--muted)]">Cycle #{snapshot.match.cycle}</span>
        </div>

        {leaderboard.length === 0 ? (
          <p className="text-xs text-[var(--muted)] py-4 text-center">
            No scored predictions yet this cycle. Pick the next over to get on the board.
          </p>
        ) : (
          <ol className="divide-y divide-[var(--border)] text-sm">
            {leaderboard.map((entry, idx) => (
              <li key={entry.userId} className="py-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-score text-base font-bold w-5 text-[var(--muted)]">
                    {idx + 1}
                  </span>
                  <span className="font-medium truncate">{entry.name}</span>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-xs text-[var(--muted)]">
                    {entry.correctCount}/{entry.totalPredicted} exact
                  </span>
                  <span className="font-score text-lg font-bold text-[var(--accent)]">
                    {entry.points} pts
                  </span>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
