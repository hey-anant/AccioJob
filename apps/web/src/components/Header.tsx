import { useState } from 'react';
import { api } from '../lib/api';
import { useMatchStore } from '../store/useMatchStore';

export function Header({
  matchId,
  pushButton,
}: {
  matchId: string;
  pushButton?: React.ReactNode;
}) {
  const {
    theme,
    toggleTheme,
    user,
    token,
    logout,
    openAuthModal,
    connectionStatus,
    snapshot,
  } = useMatchStore();
  const [simBusy, setSimBusy] = useState(false);

  const statusMeta = {
    live: {
      label: 'Live',
      dot: 'bg-[var(--accent)]',
      text: 'text-[var(--accent)]',
    },
    reconnecting: {
      label: 'Reconnecting',
      dot: 'bg-[var(--extra)] animate-pulse',
      text: 'text-[var(--extra)]',
    },
    offline: {
      label: 'Offline',
      dot: 'bg-[var(--wicket)]',
      text: 'text-[var(--wicket)]',
    },
  }[connectionStatus];

  async function runSim(action: 'pause' | 'resume' | 'ball' | 'restart') {
    if (!token || simBusy) return;
    setSimBusy(true);
    try {
      await api.simulate(matchId, token, action);
    } finally {
      setSimBusy(false);
    }
  }

  return (
    <header className="border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur">
      <div className="mx-auto max-w-7xl px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2">
            <span
              className="inline-block w-2.5 h-2.5 rounded-full bg-[var(--accent)]"
              aria-hidden="true"
            />
            <span className="font-score text-xl sm:text-2xl font-extrabold tracking-wide uppercase">
              Krikbuzz <span className="text-[var(--accent)]">Live</span>
            </span>
          </div>
          {snapshot && (
            <span className="hidden sm:inline-block text-xs text-[var(--muted)] truncate border-l border-[var(--border)] pl-3">
              {snapshot.match.title} · Cycle #{snapshot.match.cycle}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div
            role="status"
            aria-label={`Connection status: ${statusMeta.label}`}
            className="inline-flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-full border border-[var(--border)] bg-[var(--bg)] text-xs font-medium"
          >
            <span className={`w-2 h-2 rounded-full ${statusMeta.dot}`} aria-hidden="true" />
            <span className={statusMeta.text}>{statusMeta.label}</span>
          </div>

          {pushButton}

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            className="min-h-[44px] min-w-[44px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs font-medium hover:opacity-90 transition cursor-pointer"
          >
            {theme === 'dark' ? 'Light' : 'Dark'}
          </button>

          {user ? (
            <div className="flex items-center gap-2">
              <span className="hidden md:inline text-xs text-[var(--muted)]">
                {user.name}
                {user.role === 'admin' ? ' (Admin)' : ''}
              </span>
              <button
                type="button"
                onClick={logout}
                className="min-h-[44px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs font-medium hover:opacity-90 cursor-pointer"
              >
                Sign out
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal()}
              className="min-h-[44px] px-3.5 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-semibold hover:opacity-95 cursor-pointer"
            >
              Sign in
            </button>
          )}
        </div>
      </div>

      {user?.role === 'admin' && snapshot && (
        <div className="border-t border-[var(--border)] bg-[var(--bg)]/70">
          <div className="mx-auto max-w-7xl px-3 sm:px-6 py-1.5 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[var(--muted)] font-medium mr-1">Match Control:</span>
            <button
              type="button"
              disabled={simBusy}
              onClick={() => runSim(snapshot.match.paused ? 'resume' : 'pause')}
              className="min-h-[36px] px-3 rounded border border-[var(--border)] bg-[var(--surface)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {snapshot.match.paused ? 'Resume' : 'Pause'}
            </button>
            <button
              type="button"
              disabled={simBusy}
              onClick={() => runSim('ball')}
              className="min-h-[36px] px-3 rounded border border-[var(--border)] bg-[var(--surface)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              +1 Ball
            </button>
            <button
              type="button"
              disabled={simBusy}
              onClick={() => runSim('restart')}
              className="min-h-[36px] px-3 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--wicket)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              New Cycle
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
