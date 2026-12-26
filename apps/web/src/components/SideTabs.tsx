import { useState, type ReactNode } from 'react';

export function SideTabs({ ask, chat }: { ask: ReactNode; chat: ReactNode }) {
  const [tab, setTab] = useState<'ask' | 'chat'>('ask');
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        {(['ask', 'chat'] as const).map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className={`min-h-[44px] rounded-xl border text-sm font-semibold cursor-pointer ${
              tab === id
                ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                : 'bg-[var(--surface)] border-[var(--border)]'
            }`}
          >
            {id === 'ask' ? 'Ask the match' : 'Fan chat'}
          </button>
        ))}
      </div>
      {/* Ask stays mounted to keep its answer; chat remounts so it opens at the latest message. */}
      <div hidden={tab !== 'ask'}>{ask}</div>
      {tab === 'chat' && chat}
    </div>
  );
}
