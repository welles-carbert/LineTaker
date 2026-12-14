import { MessageSquare, X } from 'lucide-react';

export type ActiveTab = 'tonight' | 'picks' | 'results';

interface HeaderProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  picksCount: number;
  pendingBetsCount: number;
  chatOpen: boolean;
  onToggleChat: () => void;
  onOpenAbout: () => void;
}

export function Header({
  activeTab,
  onTabChange,
  picksCount,
  pendingBetsCount,
  chatOpen,
  onToggleChat,
  onOpenAbout,
}: HeaderProps) {
  const tabs: Array<{ id: ActiveTab; label: string; count?: number }> = [
    { id: 'tonight', label: 'Tonight' },
    { id: 'picks', label: 'Picks', count: picksCount > 0 ? picksCount : undefined },
    { id: 'results', label: 'Results', count: pendingBetsCount > 0 ? pendingBetsCount : undefined },
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-[#1E293B] bg-[#0D121C]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 md:h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => onTabChange('tonight')}
          className="flex shrink-0 items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A3D] rounded-md"
        >
          <svg
            width="26"
            height="26"
            viewBox="0 0 28 28"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect width="28" height="28" rx="6" fill="#151C2B" stroke="#28354D" />
            <path
              d="M6 19.5L11.5 14L15.5 17L22 9"
              stroke="#FF8A3D"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="22" cy="9" r="2.2" fill="#FF8A3D" />
          </svg>
          <span className="font-display text-2xl font-bold tracking-wide text-[#F3F6FC] whitespace-nowrap shrink-0">
            LineTaker
          </span>
        </button>

        {/* Zone 2 (Desktop): Primary Tabs + About */}
        <nav
          aria-label="Primary sections"
          className="hidden md:flex items-center gap-6"
        >
          <div role="tablist" className="flex items-center gap-5">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => onTabChange(tab.id)}
                  className={`relative px-2.5 py-5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:text-[#FF8A3D] ${
                    isActive
                      ? 'text-[#F3F6FC]'
                      : 'text-[#8C9BB5] hover:text-[#D9E2F2]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {tab.label}
                    {tab.count !== undefined && (
                      <span className="font-mono-num text-xs text-[#FF8A3D]">
                        ({tab.count})
                      </span>
                    )}
                  </span>
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-1 bottom-0 h-[2px] bg-[#FF8A3D]"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <span aria-hidden="true" className="h-4 w-px bg-[#232E45]" />

          <button
            type="button"
            onClick={onOpenAbout}
            className="px-2 py-2 text-sm font-medium text-[#8C9BB5] hover:text-[#F3F6FC] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A3D] rounded-md"
          >
            About
          </button>
        </nav>

        {/* Zone 3: Single Primary Action (Chat Toggle) */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={onToggleChat}
            aria-expanded={chatOpen}
            aria-controls="linetaker-chat-panel"
            className={`inline-flex items-center gap-2 rounded-lg px-3 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A3D] ${
              chatOpen
                ? 'bg-[#FF8A3D] text-[#0D121C] hover:bg-[#FF9C59]'
                : 'border border-[#2A3752] bg-[#151C2B] text-[#F3F6FC] hover:border-[#3A4B6E] hover:bg-[#1B2436]'
            }`}
          >
            {chatOpen ? (
              <X className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <MessageSquare className="h-4 w-4 shrink-0 text-[#FF8A3D]" aria-hidden="true" />
            )}
            <span>
              {chatOpen ? (
                'Close Chat'
              ) : (
                <>
                  <span className="hidden sm:inline">Analyst </span>Chat
                </>
              )}
            </span>
          </button>
        </div>
      </div>

      {/* Compact Mobile Tab Strip (< md) — keeps all 3 tabs + About visible with zero clipping */}
      <nav
        aria-label="Mobile sections"
        className="flex md:hidden items-center justify-between border-t border-[#1E293B] px-4 h-10"
      >
        <div role="tablist" className="flex items-center gap-4">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onTabChange(tab.id)}
                className={`relative py-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isActive ? 'text-[#F3F6FC]' : 'text-[#8C9BB5]'
                }`}
              >
                <span className="inline-flex items-center gap-1">
                  {tab.label}
                  {tab.count !== undefined && (
                    <span className="font-mono-num text-[11px] text-[#FF8A3D]">
                      ({tab.count})
                    </span>
                  )}
                </span>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[#FF8A3D]"
                  />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onOpenAbout}
          className="py-2 text-xs font-medium text-[#8C9BB5] hover:text-[#F3F6FC] whitespace-nowrap shrink-0"
        >
          About
        </button>
      </nav>
    </header>
  );
}
