import { useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useMatchStore } from '../store/useMatchStore';

export function AuthModal() {
  const { authModalOpen, authPromptReason, closeAuthModal, setAuth } = useMatchStore();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!authModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAuthModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [authModalOpen, closeAuthModal]);

  if (!authModalOpen) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await api.login({ email, password })
          : await api.signup({ email, password, name });
      setAuth(res.token, res.user);
      setPassword('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 id="auth-modal-title" className="text-lg font-bold">
              {mode === 'login' ? 'Sign in to Krikbuzz Live' : 'Create fan account'}
            </h2>
            {authPromptReason && (
              <p className="text-xs text-[var(--accent)] mt-1">{authPromptReason}</p>
            )}
          </div>
          <button
            type="button"
            onClick={closeAuthModal}
            aria-label="Close sign in dialog"
            className="min-h-[44px] min-w-[44px] rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`min-h-[44px] rounded-lg text-xs font-semibold border cursor-pointer ${
              mode === 'login'
                ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                : 'bg-[var(--bg)] text-[var(--text)] border-[var(--border)]'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`min-h-[44px] rounded-lg text-xs font-semibold border cursor-pointer ${
              mode === 'signup'
                ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                : 'bg-[var(--bg)] text-[var(--text)] border-[var(--border)]'
            }`}
          >
            Sign up
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          {mode === 'signup' && (
            <div>
              <label htmlFor="auth-name" className="block text-xs text-[var(--muted)] mb-1">
                Name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your fan name"
                className="w-full min-h-[44px] rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 text-sm"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs text-[var(--muted)] mb-1">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="fan@example.com"
              className="w-full min-h-[44px] rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 text-sm"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs text-[var(--muted)] mb-1">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={6}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              className="w-full min-h-[44px] rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 text-sm"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs text-[var(--wicket)] font-medium">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[44px] rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-bold hover:opacity-95 disabled:opacity-50 cursor-pointer"
          >
            {loading
              ? 'Please wait...'
              : mode === 'login'
              ? 'Sign in'
              : 'Create account'}
          </button>
        </form>
      </div>
    </div>
  );
}
