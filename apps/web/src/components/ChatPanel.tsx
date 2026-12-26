import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useMatchStore } from '../store/useMatchStore';

// The server stores chat HTML-escaped; decode so React shows the original characters.
const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const decode = (value: string) =>
  value.replace(/&(amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity]!);

export function ChatPanel({ matchId }: { matchId: string }) {
  const { token, openAuthModal, chatMessages, addChatMessage } = useMatchStore();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelError = useMatchStore((s) => s.panelError);
  const listRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  // Follow new messages unless the fan has scrolled up to read older ones.
  useEffect(() => {
    const list = listRef.current;
    if (list && pinned.current) list.scrollTop = list.scrollHeight;
  }, [chatMessages]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!token) {
      openAuthModal('Sign in to join fan chat');
      return;
    }
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setSending(true);
    try {
      const res = await api.sendChat(matchId, token, trimmed);
      addChatMessage(res.message);
      setText('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Message blocked or failed');
    } finally {
      setSending(false);
    }
  }

  return (
    <section
      aria-label="Live fan chat"
      className="rounded-xl bg-[var(--surface)] border border-[var(--border)] flex flex-col"
    >
      <div className="px-4 py-2.5 border-b border-[var(--border)] flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
          Stadium Chat
        </h2>
        <span className="text-[11px] text-[var(--muted)]">Moderated · 5 msgs / 10s</span>
      </div>

      <div
        ref={listRef}
        role="log"
        tabIndex={0}
        aria-label="Chat messages"
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        className="h-[240px] sm:h-[260px] overflow-y-auto px-3 py-2.5 space-y-2">
        {chatMessages.length === 0 ? (
          <p className="text-xs text-[var(--muted)] text-center py-8">
            {panelError ? 'Could not load chat. It will retry when you reconnect.' : 'No messages yet. Say hello to the floodlight stand.'}
          </p>
        ) : (
          chatMessages.map((msg) => (
            <div key={msg.id} className="text-sm rounded-lg bg-[var(--bg)]/60 px-3 py-2">
              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                <span className="font-semibold text-[var(--accent)]">{decode(msg.userName)}</span>
                <span>{new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
              <p className="mt-0.5 break-words">{decode(msg.text)}</p>
            </div>
          ))
        )}
      </div>

      <form onSubmit={handleSend} className="p-3 border-t border-[var(--border)] space-y-2">
        {error && (
          <p role="alert" className="text-xs text-[var(--wicket)] font-medium">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <label htmlFor="chat-input" className="sr-only">
            Chat message
          </label>
          <input
            id="chat-input"
            type="text"
            maxLength={280}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={token ? 'React to the delivery...' : 'Sign in to chat...'}
            className="flex-1 min-w-0 min-h-[44px] rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 text-sm"
          />
          <button
            type="submit"
            disabled={sending}
            className="shrink-0 whitespace-nowrap min-h-[44px] px-4 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-bold hover:opacity-95 disabled:opacity-50 cursor-pointer"
          >
            {token ? (sending ? '...' : 'Send') : 'Sign in'}
          </button>
        </div>
      </form>
    </section>
  );
}
