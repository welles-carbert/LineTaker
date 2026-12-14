import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AIPick,
  BetTypeFilter,
  DataSourceStatus,
  GradeResponse,
  GroundingCitation,
  LiveGame,
  PaperBet,
  PicksResponse,
  RiskLevel,
  SlateResponse,
  StakeRange,
} from './types';
import {
  appendPicksAsPaperBets,
  loadLastPicks,
  loadPaperBets,
  saveLastPicks,
  savePaperBets,
} from './utils/storage';
import { calculateNightlyTotals } from './utils/bettingMath';
import { Header, type ActiveTab } from './components/Header';
import { TonightTab } from './components/TonightTab';
import { PicksTab } from './components/PicksTab';
import { ResultsTab } from './components/ResultsTab';
import { ChatPanel } from './components/ChatPanel';
import { AboutModal } from './components/AboutModal';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('tonight');
  const [chatOpen, setChatOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  // Live slate state
  const [sources, setSources] = useState<DataSourceStatus[]>([]);
  const [games, setGames] = useState<LiveGame[]>([]);
  const [gameDate, setGameDate] = useState('');
  const [loadingSlate, setLoadingSlate] = useState(true);
  const [slateError, setSlateError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Tonight tab selections
  const [selectedGameIds, setSelectedGameIds] = useState<Set<string>>(() => new Set());
  const [selectedBetTypes, setSelectedBetTypes] = useState<Set<BetTypeFilter>>(
    () => new Set<BetTypeFilter>(['all'])
  );
  const [stakeRange, setStakeRange] = useState<StakeRange>('$10-20');
  const [riskLevel, setRiskLevel] = useState<RiskLevel>('medium');

  // Picks state (hydrated from localStorage if available)
  const initialPicks = useRef(loadLastPicks());
  const [picks, setPicks] = useState<AIPick[]>(() => initialPicks.current?.picks ?? []);
  const [citations, setCitations] = useState<GroundingCitation[]>(
    () => initialPicks.current?.citations ?? []
  );
  const [aiInput, setAiInput] = useState<unknown>(() => initialPicks.current?.aiInput ?? null);
  const [generatedAt, setGeneratedAt] = useState<string | null>(
    () => initialPicks.current?.generatedAt ?? null
  );
  const [findingPicks, setFindingPicks] = useState(false);
  const [picksError, setPicksError] = useState<string | null>(null);

  // Paper bets & grading state
  const [paperBets, setPaperBets] = useState<PaperBet[]>(() => loadPaperBets());
  const [grading, setGrading] = useState(false);
  const [gradeNotice, setGradeNotice] = useState<string | null>(null);
  const [gradeErrors, setGradeErrors] = useState<string[]>([]);

  // Tick every 30s so "updated X min ago" stays live
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const fetchSlate = useCallback(async (forceRefresh = false) => {
    setLoadingSlate(true);
    setSlateError(null);
    try {
      const res = await fetch(`/api/slate${forceRefresh ? '?refresh=1' : ''}`);
      const data = (await res.json()) as SlateResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Failed to load live data (${res.status})`);
      }
      setSources(data.sources ?? []);
      setGames(data.games ?? []);
      setGameDate(data.gameDate ?? '');
      setNowMs(Date.now());

      // Auto-select all games with active markets (or all games if markets aren't loaded yet) on initial load
      setSelectedGameIds((prev) => {
        if (prev.size > 0 && !forceRefresh) {
          const validIds = new Set(data.games.map((g) => g.gameId));
          const kept = Array.from(prev).filter((id) => validIds.has(id));
          if (kept.length > 0) return new Set(kept);
        }
        const withMarkets = data.games.filter((g) => g.markets.length > 0);
        const initialSelection = withMarkets.length > 0 ? withMarkets : data.games;
        return new Set(initialSelection.map((g) => g.gameId));
      });
    } catch (err) {
      setSlateError(err instanceof Error ? err.message : 'Unable to reach server');
    } finally {
      setLoadingSlate(false);
    }
  }, []);

  const gradeFinishedGames = useCallback(async (betsToGrade?: PaperBet[], silentIfNone = false) => {
    const currentBets = betsToGrade ?? loadPaperBets();
    const pending = currentBets.filter((b) => b.status === 'pending');
    if (pending.length === 0) {
      if (!silentIfNone) {
        setGradeNotice('No pending paper bets to grade.');
      }
      return;
    }

    setGrading(true);
    setGradeErrors([]);
    if (!silentIfNone) setGradeNotice(null);

    try {
      const res = await fetch('/api/grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bets: pending }),
      });
      const data = (await res.json()) as GradeResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Grading failed (${res.status})`);
      }

      if (data.errors?.length) {
        setGradeErrors(data.errors);
      }

      if (data.updates.length > 0) {
        const updateMap = new Map(data.updates.map((u) => [u.betId, u]));
        setPaperBets((prev) => {
          const updated = prev.map((bet) => {
            const u = updateMap.get(bet.id);
            if (!u) return bet;
            return {
              ...bet,
              status: u.status,
              settlementNote: u.settlementNote,
              profit: u.profit,
              settledAt: u.settledAt,
            };
          });
          savePaperBets(updated);
          return updated;
        });
        setGradeNotice(
          `Settled ${data.updates.length} paper bet${data.updates.length === 1 ? '' : 's'} from official final NBA box scores.`
        );
      } else if (!silentIfNone) {
        setGradeNotice('Checked live NBA scoreboard — no pending games are final yet.');
      }
    } catch (err) {
      setGradeErrors([err instanceof Error ? err.message : 'Unable to grade finished games']);
    } finally {
      setGrading(false);
    }
  }, []);

  // Load live data AND auto-grade finished paper bets on page load
  useEffect(() => {
    void fetchSlate(false);
    void gradeFinishedGames(loadPaperBets(), true);
  }, [fetchSlate, gradeFinishedGames]);

  function handleToggleGame(gameId: string) {
    setSelectedGameIds((prev) => {
      const next = new Set(prev);
      if (next.has(gameId)) {
        next.delete(gameId);
      } else {
        next.add(gameId);
      }
      return next;
    });
  }

  function handleToggleSelectAll() {
    setSelectedGameIds((prev) => {
      if (prev.size === games.length) {
        return new Set();
      }
      return new Set(games.map((g) => g.gameId));
    });
  }

  function handleToggleBetType(type: BetTypeFilter) {
    setSelectedBetTypes((prev) => {
      if (type === 'all') {
        return new Set<BetTypeFilter>(['all']);
      }
      const next = new Set(prev);
      next.delete('all');
      if (next.has(type)) {
        next.delete(type);
      } else {
        next.add(type);
      }
      if (next.size === 0) {
        next.add('all');
      }
      return next;
    });
  }

  function handleChangeRiskLevel(level: RiskLevel) {
    setRiskLevel(level);
    if (level === 'low') {
      // Remove player prop filters when switching to Low risk (game lines only)
      setSelectedBetTypes((prev) => {
        const next = new Set(prev);
        next.delete('points');
        next.delete('rebounds');
        next.delete('assists');
        if (next.size === 0) next.add('all');
        return next;
      });
    }
  }

  async function handleFindBestBets() {
    setFindingPicks(true);
    setPicksError(null);
    setActiveTab('picks');

    try {
      const res = await fetch('/api/picks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          selectedGameIds: Array.from(selectedGameIds),
          betTypes: Array.from(selectedBetTypes),
          stakeRange,
          riskLevel,
        }),
      });

      const data = (await res.json()) as PicksResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `AI analysis failed (${res.status})`);
      }

      setPicks(data.picks);
      setCitations(data.citations ?? []);
      setAiInput(data.aiInput);
      setGeneratedAt(data.generatedAt);
      saveLastPicks({
        generatedAt: data.generatedAt,
        picks: data.picks,
        citations: data.citations ?? [],
        aiInput: data.aiInput,
      });

      // Automatically save all generated picks as paper bets in localStorage
      setPaperBets((prev) => appendPicksAsPaperBets(prev, data.picks, data.generatedAt));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate AI picks';
      setPicksError(msg);
      setActiveTab('tonight');
    } finally {
      setFindingPicks(false);
    }
  }

  function handleClearHistory() {
    setPaperBets([]);
    savePaperBets([]);
    setGradeNotice('Paper betting ledger reset to $1,000.00.');
    setGradeErrors([]);
  }

  const pendingCount = paperBets.filter((b) => b.status === 'pending').length;
  const tonightSummary = gameDate
    ? calculateNightlyTotals(paperBets).find((n) => n.date === gameDate) ?? null
    : null;

  return (
    <div className="flex min-h-screen flex-col bg-[#0D121C] text-[#F3F6FC]">
      <Header
        activeTab={activeTab}
        onTabChange={setActiveTab}
        picksCount={picks.length}
        pendingBetsCount={pendingCount}
        chatOpen={chatOpen}
        onToggleChat={() => setChatOpen((v) => !v)}
        onOpenAbout={() => setAboutOpen(true)}
      />

      {/* Main Content + Right Chat Panel */}
      <div className="mx-auto flex w-full max-w-[1440px] flex-1">
        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {activeTab === 'tonight' && (
            <TonightTab
              sources={sources}
              games={games}
              gameDate={gameDate}
              loadingSlate={loadingSlate}
              slateError={slateError}
              nowMs={nowMs}
              selectedGameIds={selectedGameIds}
              onToggleGame={handleToggleGame}
              onToggleSelectAll={handleToggleSelectAll}
              selectedBetTypes={selectedBetTypes}
              onToggleBetType={handleToggleBetType}
              stakeRange={stakeRange}
              onChangeStakeRange={setStakeRange}
              riskLevel={riskLevel}
              onChangeRiskLevel={handleChangeRiskLevel}
              onRefresh={() => void fetchSlate(true)}
              onFindBestBets={() => void handleFindBestBets()}
              findingPicks={findingPicks}
              picksError={picksError}
              tonightSummary={tonightSummary}
            />
          )}

          {activeTab === 'picks' && (
            <PicksTab
              picks={picks}
              citations={citations}
              aiInput={aiInput}
              generatedAt={generatedAt}
              findingPicks={findingPicks}
              picksError={picksError}
              onGoToTonight={() => setActiveTab('tonight')}
            />
          )}

          {activeTab === 'results' && (
            <ResultsTab
              bets={paperBets}
              grading={grading}
              gradeNotice={gradeNotice}
              gradeErrors={gradeErrors}
              onGradeFinishedGames={() => void gradeFinishedGames(paperBets, false)}
              onClearHistory={handleClearHistory}
              onGoToTonight={() => setActiveTab('tonight')}
            />
          )}
        </main>

        <ChatPanel
          open={chatOpen}
          onClose={() => setChatOpen(false)}
          games={games}
          picks={picks}
          paperBets={paperBets}
        />
      </div>

      {/* Quiet Footer */}
      <footer className="border-t border-[#1E293B] bg-[#0D121C] py-4">
        <div className="mx-auto max-w-[1440px] px-4 text-center text-xs text-[#7B8BA6] sm:px-6 lg:px-8">
          Paper betting only. Follow your state&apos;s laws.
        </div>
      </footer>

      <AboutModal open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </div>
  );
}
