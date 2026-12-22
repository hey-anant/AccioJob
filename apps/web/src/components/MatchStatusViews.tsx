export function LoadingSkeleton() {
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

export function ErrorRetryCard({ onRetry }: { onRetry: () => void }) {
  return (
    <main className="mx-auto max-w-md px-4 py-16 text-center space-y-4">
      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-6">
        <h1 className="text-lg font-bold">Unable to load live match</h1>
        <p className="text-sm text-[var(--muted)] mt-1">
          Check your connection and retry to sync the floodlight feed.
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 min-h-[44px] px-5 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-bold cursor-pointer"
        >
          Retry
        </button>
      </div>
    </main>
  );
}

export function OfflineBanner({ lastUpdatedAt }: { lastUpdatedAt: string }) {
  return (
    <div
      role="status"
      className="bg-[var(--surface)] border-b border-[var(--border)] px-4 py-1.5 text-center text-xs text-[var(--muted)]"
    >
      Showing cached offline scorecard · Last updated{' '}
      {new Date(lastUpdatedAt).toLocaleTimeString()}
    </div>
  );
}
