import { useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useMatchStore } from '../store/useMatchStore';

const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'Who is the best bowler?',
  'What is the current score and run rate?',
  'What is the required rate?',
];

export function AskPanel({
  matchId,
  voiceButton,
}: {
  matchId: string;
  voiceButton?: (onTranscript: (q: string) => void) => React.ReactNode;
}) {
  const { token, openAuthModal } = useMatchStore();
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submitQuestion(qText: string) {
    setError(null);
    if (!token) {
      openAuthModal('Sign in to ask grounded match questions');
      return;
    }
    const trimmed = qText.trim();
    if (!trimmed || loading) return;

    setLoading(true);
    try {
      const res = await api.askMatch(matchId, token, trimmed);
      setAnswer(res.answer);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not answer question');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section
      aria-label="Ask the match"
      className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
          Ask the Match
        </h2>
        <span className="text-[11px] text-[var(--muted)]">Grounded DB facts only</span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => {
              setQuestion(q);
              void submitQuestion(q);
            }}
            className="min-h-[36px] px-2.5 rounded-full border border-[var(--border)] bg-[var(--bg)] text-[11px] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
          >
            {q}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitQuestion(question);
        }}
        className="flex gap-2"
      >
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-input"
          type="text"
          maxLength={300}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={token ? 'Ask score, top scorer, target...' : 'Sign in to ask...'}
          className="flex-1 min-w-0 min-h-[44px] rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 text-sm"
        />
        {voiceButton?.((transcript) => {
          setQuestion(transcript);
          void submitQuestion(transcript);
        })}
        <button
          type="submit"
          disabled={loading}
          className="shrink-0 whitespace-nowrap min-h-[44px] px-4 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-bold hover:opacity-95 disabled:opacity-50 cursor-pointer"
        >
          {loading ? '...' : 'Ask'}
        </button>
      </form>

      {error && (
        <p role="alert" className="text-xs text-[var(--wicket)] font-medium">
          {error}
        </p>
      )}
      {answer && (
        <div className="rounded-lg bg-[var(--bg)] border border-[var(--border)] p-3 text-sm leading-relaxed">
          {answer}
        </div>
      )}
    </section>
  );
}
