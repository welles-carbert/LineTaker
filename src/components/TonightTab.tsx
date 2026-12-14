import { AlertTriangle, Check, CheckCircle2, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import type {
  BetTypeFilter,
  DataSourceStatus,
  LiveGame,
  RiskLevel,
  SportsMarketType,
  StakeRange,
} from '../types';
import { STAKE_RANGES, type NightlySummary } from '../utils/bettingMath';
import { formatCurrency, formatMinutesAgo } from '../utils/storage';

const BET_TYPE_OPTIONS: Array<{
  id: BetTypeFilter;
  label: string;
  isProp: boolean;
}> = [
  { id: 'all', label: 'All', isProp: false },
  { id: 'moneyline', label: 'Moneyline', isProp: false },
  { id: 'spreads', label: 'Spread', isProp: false },
  { id: 'totals', label: 'Total', isProp: false },
  { id: 'points', label: 'Points', isProp: true },
  { id: 'rebounds', label: 'Rebounds', isProp: true },
  { id: 'assists', label: 'Assists', isProp: true },
];

const STAKE_RANGE_OPTIONS: StakeRange[] = ['$1-10', '$10-20', '$20-30', '$30-40', '$40-50'];

const RISK_OPTIONS: Array<{
  id: RiskLevel;
  label: string;
  explanation: string;
}> = [
  {
    id: 'low',
    label: 'Low',
    explanation: 'Game lines only (moneyline, spread, total) — lower variance, no player props.',
  },
  {
    id: 'medium',
    label: 'Medium',
    explanation: 'Balanced mix of game lines and player props with moderate variance.',
  },
  {
    id: 'high',
    label: 'High',
    explanation: 'All eligible markets including underdogs and higher-upside player props.',
  },
];

function abbreviateInjuryStatus(status: string): { short: string; colorClass: string } {
  const s = status.toLowerCase();
  if (s.includes('out')) return { short: 'OUT', colorClass: 'text-[#EF4444]' };
  if (s.includes('doubt')) return { short: 'DBT', colorClass: 'text-[#F97316]' };
  if (s.includes('day') || s.includes('quest') || s.includes('prob')) {
    return { short: 'DTD', colorClass: 'text-[#F59E0B]' };
  }
  return { short: status.slice(0, 3).toUpperCase(), colorClass: 'text-[#F59E0B]' };
}

interface TonightTabProps {
  sources: DataSourceStatus[];
  games: LiveGame[];
  gameDate: string;
  loadingSlate: boolean;
  slateError: string | null;
  nowMs: number;
  selectedGameIds: Set<string>;
  onToggleGame: (gameId: string) => void;
  onToggleSelectAll: () => void;
  selectedBetTypes: Set<BetTypeFilter>;
  onToggleBetType: (type: BetTypeFilter) => void;
  stakeRange: StakeRange;
  onChangeStakeRange: (range: StakeRange) => void;
  riskLevel: RiskLevel;
  onChangeRiskLevel: (level: RiskLevel) => void;
  onRefresh: () => void;
  onFindBestBets: () => void;
  findingPicks: boolean;
  picksError: string | null;
  tonightSummary: NightlySummary | null;
}

export function TonightTab({
  sources,
  games,
  gameDate,
  loadingSlate,
  slateError,
  nowMs,
  selectedGameIds,
  onToggleGame,
  onToggleSelectAll,
  selectedBetTypes,
  onToggleBetType,
  stakeRange,
  onChangeStakeRange,
  riskLevel,
  onChangeRiskLevel,
  onRefresh,
  onFindBestBets,
  findingPicks,
  picksError,
  tonightSummary,
}: TonightTabProps) {
  // Count markets per type across selected games (or all games if none selected yet)
  const referenceGames =
    selectedGameIds.size > 0
      ? games.filter((g) => selectedGameIds.has(g.gameId))
      : games;

  const marketCounts: Record<SportsMarketType, number> = {
    moneyline: 0,
    spreads: 0,
    totals: 0,
    points: 0,
    rebounds: 0,
    assists: 0,
  };

  for (const g of referenceGames) {
    for (const m of g.markets) {
      marketCounts[m.marketType] = (marketCounts[m.marketType] ?? 0) + 1;
    }
  }

  const totalMarketsAcrossRef = Object.values(marketCounts).reduce((a, b) => a + b, 0);
  const allSelected = games.length > 0 && selectedGameIds.size === games.length;
  const activeRiskInfo = RISK_OPTIONS.find((r) => r.id === riskLevel) ?? RISK_OPTIONS[1];

  const eligibleMarketsSelected = referenceGames.reduce((sum, g) => {
    const count = g.markets.filter((m) => {
      if (riskLevel === 'low' && (m.marketType === 'points' || m.marketType === 'rebounds' || m.marketType === 'assists')) {
        return false;
      }
      return selectedBetTypes.has('all') || selectedBetTypes.has(m.marketType);
    }).length;
    return sum + count;
  }, 0);

  const canFindBets =
    !loadingSlate && !findingPicks && selectedGameIds.size > 0 && eligibleMarketsSelected > 0;

  return (
    <div className="space-y-6">
      {/* Live Data Sources Status Panel */}
      <section
        aria-label="Live data source status"
        className="rounded-xl border border-[#232E45] bg-[#151C2B] p-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3 sm:divide-x sm:divide-[#232E45]">
            {sources.length === 0 && loadingSlate ? (
              ['NBA Scoreboard', 'Polymarket Odds', 'ESPN Injuries'].map((name, idx) => (
                <div key={name} className={idx > 0 ? 'sm:pl-4' : ''}>
                  <div className="text-xs font-semibold text-[#9BA8C0]">{name}</div>
                  <div className="mt-1 h-4 w-32 animate-pulse rounded bg-[#1F293D]" />
                </div>
              ))
            ) : (
              sources.map((src, idx) => (
                <div key={src.id} className={idx > 0 ? 'sm:pl-4' : ''}>
                  <div className="flex items-center gap-2">
                    {src.ok ? (
                      <CheckCircle2
                        className="h-3.5 w-3.5 shrink-0 text-[#22C55E]"
                        aria-hidden="true"
                      />
                    ) : (
                      <AlertTriangle
                        className="h-3.5 w-3.5 shrink-0 text-[#EF4444]"
                        aria-hidden="true"
                      />
                    )}
                    <span className="text-xs font-semibold text-[#F3F6FC]">{src.name}</span>
                    {src.ok && src.details && (
                      <span className="font-mono-num text-[11px] text-[#8C9BB5]">
                        · {src.details}
                      </span>
                    )}
                  </div>
                  {src.ok ? (
                    <p className="mt-1 pl-5 font-mono-num text-xs text-[#8C9BB5]">
                      {formatMinutesAgo(src.updatedAt, nowMs)}
                    </p>
                  ) : (
                    <p className="mt-1 pl-5 text-xs text-[#FCA5A5]">
                      Error: {src.error || 'Source unavailable'}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loadingSlate}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#2C3A57] bg-[#0D121C] px-3.5 py-2 text-xs font-semibold text-[#E6ECF8] hover:border-[#FF8A3D]/60 hover:text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loadingSlate ? 'animate-spin text-[#FF8A3D]' : ''}`}
              aria-hidden="true"
            />
            <span>{loadingSlate ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>

        {slateError && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#FCA5A5]"
          >
            Live feed request failed: {slateError}
          </div>
        )}
      </section>

      {/* Main 12-Column Workspace: Games (8 cols) + Strategy Controls (4 cols) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left 8 Columns: Tonight's Games */}
        <section aria-label="Tonight's NBA Games" className="lg:col-span-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-wide text-[#F3F6FC]">
                Tonight&apos;s NBA Slate
              </h1>
              <p className="mt-0.5 text-xs text-[#8C9BB5]">
                {gameDate ? `Schedule date ${gameDate} ET` : 'Loading live schedule'}
                <span aria-hidden="true"> · </span>
                <span className="font-mono-num">
                  {selectedGameIds.size} of {games.length} selected
                </span>
              </p>
            </div>

            {games.length > 0 && (
              <button
                type="button"
                onClick={onToggleSelectAll}
                className="rounded-lg border border-[#28354D] bg-[#151C2B] px-3.5 py-1.5 text-xs font-semibold text-[#D7E0F0] hover:border-[#FF8A3D]/60 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                {allSelected ? 'Deselect all' : 'Select all'}
              </button>
            )}
          </div>

          {loadingSlate && games.length === 0 ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-36 animate-pulse rounded-xl border border-[#232E45] bg-[#151C2B]"
                />
              ))}
            </div>
          ) : games.length === 0 ? (
            <div className="rounded-xl border border-[#232E45] bg-[#151C2B] p-8 text-center">
              <p className="font-display text-xl font-bold text-[#F3F6FC]">
                {sources.some((s) => s.id === 'nba' && !s.ok)
                  ? 'NBA Scoreboard feed is currently unavailable'
                  : 'No NBA games scheduled on today’s live scoreboard'}
              </p>
              <p className="mx-auto mt-2 max-w-md text-sm text-[#8C9BB5]">
                LineTaker only displays real matchups from the live NBA scoreboard feed and never
                substitutes synthetic games. Check the source error above or click Refresh.
              </p>
              <button
                type="button"
                onClick={onRefresh}
                className="mt-4 rounded-lg bg-[#FF8A3D] px-4 py-2 text-sm font-semibold text-[#0D121C] hover:bg-[#FF9C59] transition-colors"
              >
                Refresh live feeds
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {games.map((game) => {
                const isSelected = selectedGameIds.has(game.gameId);
                const isFinal = game.gameStatus === 3;
                const isLive = game.gameStatus === 2;
                const visibleInjuries = game.injuries.slice(0, 4);
                const extraInjuries = Math.max(0, game.injuries.length - visibleInjuries.length);

                return (
                  <button
                    key={game.gameId}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onToggleGame(game.gameId)}
                    className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A3D] ${
                      isSelected
                        ? 'border-[#FF8A3D] bg-[#1A2235]'
                        : 'border-[#232E45] bg-[#151C2B] hover:border-[#344466] hover:bg-[#182032]'
                    }`}
                  >
                    <div>
                      {/* Top line: Tip time / status + market count + selection checkmark */}
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 text-[#9BA8C0] min-w-0">
                          <span
                            className={`font-mono-num font-semibold whitespace-nowrap ${
                              isLive
                                ? 'text-[#FF8A3D]'
                                : isFinal
                                ? 'text-[#22C55E]'
                                : 'text-[#C6D2E6]'
                            }`}
                          >
                            {game.gameStatusText}
                          </span>
                          <span aria-hidden="true" className="text-[#475569]">
                            ·
                          </span>
                          <span className="font-mono-num truncate">
                            {game.markets.length}{' '}
                            {game.markets.length === 1 ? 'market' : 'markets'}
                          </span>
                        </div>

                        <span
                          aria-hidden="true"
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                            isSelected
                              ? 'border-[#FF8A3D] bg-[#FF8A3D] text-[#0D121C]'
                              : 'border-[#334155] bg-[#0D121C] text-transparent'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5 stroke-[3]" />
                        </span>
                      </div>

                      {/* Teams + Records + Scores */}
                      <div className="mt-3 space-y-2">
                        {[
                          { team: game.awayTeam, label: 'Away' },
                          { team: game.homeTeam, label: 'Home' },
                        ].map(({ team }) => (
                          <div
                            key={team.tricode}
                            className="flex items-baseline justify-between gap-2"
                          >
                            <div className="flex items-baseline gap-2 min-w-0">
                              <span className="font-display text-lg font-bold tracking-wide text-[#F3F6FC] w-9 shrink-0">
                                {team.tricode}
                              </span>
                              <span className="truncate text-sm font-medium text-[#CBD5E1]">
                                {team.name}
                              </span>
                            </div>
                            <div className="flex items-baseline gap-3 shrink-0 font-mono-num">
                              <span className="text-xs text-[#8C9BB5]">
                                {team.wins}-{team.losses}
                              </span>
                              {(isLive || isFinal) && (
                                <span className="text-sm font-semibold text-[#F3F6FC] w-7 text-right">
                                  {team.score}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Injury Tags */}
                    <div className="mt-3.5 border-t border-[#232E45] pt-2.5">
                      {visibleInjuries.length === 0 ? (
                        <p className="text-[11px] text-[#6B7A96]">No ESPN injuries reported</p>
                      ) : (
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
                          {visibleInjuries.map((inj, i) => {
                            const tag = abbreviateInjuryStatus(inj.status);
                            return (
                              <span
                                key={`${inj.teamTricode}-${inj.playerName}-${i}`}
                                className="inline-flex items-center gap-1 text-[#C5D1E5]"
                                title={`${inj.teamTricode} ${inj.playerName} (${inj.status}${inj.detail ? ` — ${inj.detail}` : ''})`}
                              >
                                <span className={`font-mono-num font-semibold ${tag.colorClass}`}>
                                  {tag.short}
                                </span>
                                <span className="truncate max-w-[125px]">{inj.playerName}</span>
                              </span>
                            );
                          })}
                          {extraInjuries > 0 && (
                            <span className="font-mono-num text-[#8C9BB5]">
                              +{extraInjuries} more
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Right 4 Columns: Analysis Strategy Panel */}
        <aside
          aria-label="Bet analysis controls"
          className="lg:col-span-4 rounded-xl border border-[#232E45] bg-[#151C2B] p-5 space-y-5 lg:sticky lg:top-20"
        >
          <div>
            <h2 className="font-display text-xl font-bold tracking-wide text-[#F3F6FC]">
              Analysis Settings
            </h2>
            <p className="mt-0.5 text-xs text-[#8C9BB5]">
              Filter active Polymarket lines and configure paper stake sizing.
            </p>
          </div>

          {/* Bet-Type Pills */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#D7E0F0]">Bet types</span>
              <span className="font-mono-num text-[#8C9BB5]">
                {eligibleMarketsSelected} matching
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {BET_TYPE_OPTIONS.map((opt) => {
                const count =
                  opt.id === 'all' ? totalMarketsAcrossRef : marketCounts[opt.id] ?? 0;
                const blockedByLowRisk = riskLevel === 'low' && opt.isProp;
                const disabled = count === 0 || blockedByLowRisk;
                const active = !disabled && selectedBetTypes.has(opt.id);

                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={disabled}
                    aria-pressed={active}
                    onClick={() => onToggleBetType(opt.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A3D] ${
                      disabled
                        ? 'cursor-not-allowed border-[#1F293D] bg-[#101623] text-[#4E5C75] opacity-60'
                        : active
                        ? 'border-[#FF8A3D] bg-[#FF8A3D]/15 text-[#FF8A3D]'
                        : 'border-[#2A3752] bg-[#0D121C] text-[#CBD5E1] hover:border-[#42557A] hover:text-white'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {opt.id !== 'all' && (
                      <span className="font-mono-num text-[11px] opacity-75">{count}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Stake Range */}
          <div className="space-y-2 border-t border-[#232E45] pt-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#D7E0F0]">Paper stake range</span>
              <span className="text-[#8C9BB5]">Bigger edge = bigger stake</span>
            </div>
            <div className="grid grid-cols-5 gap-1.5 rounded-lg bg-[#0D121C] p-1 border border-[#232E45]">
              {STAKE_RANGE_OPTIONS.map((range) => {
                const active = stakeRange === range;
                return (
                  <button
                    key={range}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangeStakeRange(range)}
                    className={`rounded-md py-1.5 font-mono-num text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A3D] ${
                      active
                        ? 'bg-[#FF8A3D] text-[#0D121C]'
                        : 'text-[#9BA8C0] hover:text-[#F3F6FC]'
                    }`}
                  >
                    {range}
                  </button>
                );
              })}
            </div>
            {(() => {
              const [minStake, maxStake] = STAKE_RANGES[stakeRange];
              return (
                <div className="space-y-1 rounded-lg border border-[#232E45] bg-[#0D121C]/70 px-3 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#8C9BB5]">Est. nightly total (5 picks)</span>
                    <span className="font-mono-num font-semibold text-[#F3F6FC]">
                      ${minStake * 5}–${maxStake * 5}
                    </span>
                  </div>
                  {tonightSummary && (
                    <div className="flex items-center justify-between gap-2 border-t border-[#1E293B] pt-1.5">
                      <span className="text-[#8C9BB5]">
                        Logged tonight ({tonightSummary.betCount})
                      </span>
                      <span className="font-mono-num font-semibold text-[#CBD5E1]">
                        {formatCurrency(tonightSummary.totalStake)}
                        {tonightSummary.hasSettled && (
                          <span
                            className={`ml-1.5 ${
                              tonightSummary.totalProfit > 0
                                ? 'text-[#22C55E]'
                                : tonightSummary.totalProfit < 0
                                ? 'text-[#EF4444]'
                                : 'text-[#9BA8C0]'
                            }`}
                          >
                            ({formatCurrency(tonightSummary.totalProfit, true)})
                          </span>
                        )}
                      </span>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Risk Level */}
          <div className="space-y-2 border-t border-[#232E45] pt-4">
            <span className="block text-xs font-semibold text-[#D7E0F0]">Risk level</span>
            <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-[#0D121C] p-1 border border-[#232E45]">
              {RISK_OPTIONS.map((opt) => {
                const active = riskLevel === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangeRiskLevel(opt.id)}
                    className={`rounded-md py-1.5 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A3D] ${
                      active
                        ? 'bg-[#1F2B42] text-[#FF8A3D] border border-[#FF8A3D]/40'
                        : 'text-[#9BA8C0] hover:text-[#F3F6FC] border border-transparent'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <p className="text-xs leading-relaxed text-[#9BA8C0]">{activeRiskInfo.explanation}</p>
          </div>

          {/* Primary CTA: Find best bets */}
          <div className="border-t border-[#232E45] pt-4 space-y-3">
            <button
              type="button"
              disabled={!canFindBets}
              onClick={onFindBestBets}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#FF8A3D] px-4 py-3 text-sm font-bold text-[#0D121C] hover:bg-[#FF9C59] transition-colors disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              {findingPicks ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Analyzing live lines &amp; news...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>Find best bets</span>
                </>
              )}
            </button>

            {selectedGameIds.size > 0 && eligibleMarketsSelected === 0 && !loadingSlate && (
              <p className="text-xs text-[#F59E0B]">
                No open Polymarket lines match your current game and bet-type filters.
              </p>
            )}

            {picksError && (
              <div
                role="alert"
                className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2.5 text-xs text-[#FCA5A5]"
              >
                {picksError}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
