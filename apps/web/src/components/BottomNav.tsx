import { useMatchStore, type MobileTab } from '../store/useMatchStore';

const TABS: Array<{ id: MobileTab; label: string }> = [
  { id: 'live', label: 'Live' },
  { id: 'predict', label: 'Predict' },
  { id: 'chat', label: 'Chat' },
  { id: 'ask', label: 'Ask' },
  { id: 'table', label: 'Table' },
];

export function BottomNav() {
  const { mobileTab, setMobileTab } = useMatchStore();

  return (
    <nav
      aria-label="Match sections"
      className="fixed bottom-0 inset-x-0 z-30 lg:hidden border-t border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur"
    >
      <div className="grid grid-cols-5">
        {TABS.map((tab) => {
          const active = mobileTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMobileTab(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={`min-h-[48px] flex flex-col items-center justify-center text-xs font-semibold transition cursor-pointer ${
                active
                  ? 'text-[var(--accent)] border-t-2 border-[var(--accent)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
