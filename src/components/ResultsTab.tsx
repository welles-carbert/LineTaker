import { useState } from 'react';
import { CheckCircle2, Loader2, RefreshCw, Trash2, X } from 'lucide-react';
import type { BetStatus, PaperBet } from '../types';
import {
  calculateAvgBetProbFromDailyProfit,
  calculateBankrollStats,
  calculateNightlyTotals,
  STARTING_BANKROLL,
} from '../utils/bettingMath';
import { formatCurrency } from '../utils/storage';
import { BankrollChart } from './BankrollChart';

interface ResultsTabProps {
  bets: PaperBet[];
  grading: boolean;
  gradeNotice: string | null;
  gradeErrors: string[];
  onGradeFinishedGames: () => void;
  onClearHistory: () => void;
  onGoToTonight: () => void;
}

const STATUS_FILTERS: Array<{ id: 'all' | BetStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'won', label: 'Won' },
  { id: 'lost', label: 'Lost' },
  { id: 'push', label: 'Push' },
];

function renderStatusText(status: BetStatus) {
  if (status === 'won') {
    return <span className="font-semibold text-[#22C55E]">Won</span>;
  }
  if (status === 'lost') {
    return <span className="font-semibold text-[#EF4444]">Lost</span>;
  }
  if (status === 'push') {
    return <span className="font-semibold text-[#F59E0B]">Push</span>;
  }
  return <span className="font-medium text-[#9BA8C0]">Pending</span>;
}

export function ResultsTab({
  bets,
  grading,
  gradeNotice,
  gradeErrors,
  onGradeFinishedGames,
  onClearHistory,
  onGoToTonight,
}: ResultsTabProps) {
  const [filter, setFilter] = useState<'all' | BetStatus>('all');
  const [selectedNight, setSelectedNight] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const stats = calculateBankrollStats(bets, STARTING_BANKROLL);
  const nightlyTotals = calculateNightlyTotals(bets);
  const grandTotalStake = nightlyTotals.reduce((sum, n) => sum + n.totalStake, 0);

  // Overall stake-weighted market prob across settled bets (default 50% if none settled)
  const settledBets = bets.filter((b) => b.status !== 'pending');
  const overallAvgMarketProb =
    stats.totalSettledStake > 0
      ? Number(
          (
            settledBets.reduce((sum, b) => sum + b.stake * b.marketProb, 0) /
            stats.totalSettledStake
          ).toFixed(1)
        )
      : bets.length > 0 && grandTotalStake > 0
      ? Number(
          (
            bets.reduce((sum, b) => sum + b.stake * b.marketProb, 0) / grandTotalStake
          ).toFixed(1)
        )
      : 50;

  const overallProfitProb =
    stats.totalSettledStake > 0
      ? calculateAvgBetProbFromDailyProfit(
          stats.totalProfit,
          stats.totalSettledStake,
          overallAvgMarketProb
        )
      : null;

  // Interactive Daily Profit -> Avg Bet Probability inputs (default to latest settled night or overall)
  const defaultNight =
    (selectedNight ? nightlyTotals.find((n) => n.date === selectedNight) : null) ??
    nightlyTotals.find((n) => n.hasSettled) ??
    nightlyTotals[0] ??
    null;

  const [customProfitInput, setCustomProfitInput] = useState<string | null>(null);
  const [customStakeInput, setCustomStakeInput] = useState<string | null>(null);
  const [customMarketProbInput, setCustomMarketProbInput] = useState<string | null>(null);

  const activeDailyProfitStr =
    customProfitInput ?? (defaultNight ? String(defaultNight.totalProfit) : '15');
  const activeDailyStakeStr =
    customStakeInput ??
    (defaultNight
      ? String(defaultNight.settledStake > 0 ? defaultNight.settledStake : defaultNight.totalStake)
      : '75');
  const activeMarketProbStr =
    customMarketProbInput ?? (defaultNight ? String(defaultNight.avgMarketProb) : '50');

  const parsedDailyProfit = Number(activeDailyProfitStr);
  const parsedDailyStake = Number(activeDailyStakeStr);
  const parsedMarketProb = Number(activeMarketProbStr);

  const dailyProbResult = calculateAvgBetProbFromDailyProfit(
    Number.isFinite(parsedDailyProfit) ? parsedDailyProfit : 0,
    Number.isFinite(parsedDailyStake) && parsedDailyStake > 0 ? parsedDailyStake : 0,
    Number.isFinite(parsedMarketProb) && parsedMarketProb > 0 ? parsedMarketProb : 50
  );

  function handleSelectNight(date: string) {
    setSelectedNight((prev) => (prev === date ? null : date));
    // Reset manual overrides so calculator syncs immediately to the clicked night's profit
    setCustomProfitInput(null);
    setCustomStakeInput(null);
    setCustomMarketProbInput(null);
  }

  const filteredBets = bets.filter((b) => {
    if (filter !== 'all' && b.status !== filter) return false;
    if (selectedNight && (b.gameDate || b.createdAt.slice(0, 10)) !== selectedNight) {
      return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-wide text-[#F3F6FC]">
            Paper Betting Results
          </h1>
          <p className="mt-0.5 text-xs text-[#8C9BB5]">
            Stored locally in your browser · Graded against official NBA final scores and box scores
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {bets.length > 0 && !confirmClear && (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A3752] bg-[#151C2B] px-3 py-2 text-xs font-semibold text-[#9BA8C0] hover:border-[#EF4444]/60 hover:text-[#FCA5A5] transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset book</span>
            </button>
          )}

          {confirmClear && (
            <div className="inline-flex items-center gap-2 rounded-lg border border-[#EF4444]/50 bg-[#EF4444]/10 px-3 py-1.5 text-xs">
              <span className="text-[#FCA5A5]">Clear all paper bets?</span>
              <button
                type="button"
                onClick={() => {
                  onClearHistory();
                  setSelectedNight(null);
                  setConfirmClear(false);
                }}
                className="font-bold text-[#EF4444] hover:underline"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="text-[#CBD5E1] hover:underline"
              >
                Cancel
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onGradeFinishedGames}
            disabled={grading}
            className="inline-flex items-center gap-2 rounded-lg bg-[#FF8A3D] px-4 py-2 text-xs font-bold text-[#0D121C] hover:bg-[#FF9C59] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {grading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Grading games...</span>
              </>
            ) : (
              <>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Grade finished games</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Grading Feedback */}
      {gradeNotice && (
        <div className="flex items-center gap-2 rounded-lg border border-[#232E45] bg-[#151C2B] px-4 py-2.5 text-xs text-[#CBD5E1]">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#22C55E]" aria-hidden="true" />
          <span>{gradeNotice}</span>
        </div>
      )}

      {gradeErrors.length > 0 && (
        <div
          role="alert"
          className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-2.5 text-xs text-[#FCA5A5]"
        >
          Grading warnings: {gradeErrors.join(' · ')}
        </div>
      )}

      {/* 4 KPI Tiles */}
      <section aria-label="Performance metrics" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-[#232E45] bg-[#151C2B] p-4">
          <div className="text-xs font-medium text-[#8C9BB5]">Record (W-L-P)</div>
          <div className="mt-1.5 font-mono-num text-2xl font-bold text-[#F3F6FC]">
            {stats.wins}-{stats.losses}-{stats.pushes}
          </div>
          <div className="mt-1 font-mono-num text-xs text-[#8C9BB5]">
            {stats.pending} pending
          </div>
        </div>

        <div className="rounded-xl border border-[#232E45] bg-[#151C2B] p-4">
          <div className="text-xs font-medium text-[#8C9BB5]">ROI</div>
          <div
            className={`mt-1.5 font-mono-num text-2xl font-bold ${
              stats.roiPct > 0
                ? 'text-[#22C55E]'
                : stats.roiPct < 0
                ? 'text-[#EF4444]'
                : 'text-[#F3F6FC]'
            }`}
          >
            {stats.roiPct > 0 ? '+' : ''}
            {stats.roiPct.toFixed(1)}%
          </div>
          <div className="mt-1 font-mono-num text-xs text-[#8C9BB5]">
            {formatCurrency(stats.totalSettledStake)} settled
          </div>
        </div>

        <div className="rounded-xl border border-[#232E45] bg-[#151C2B] p-4">
          <div className="text-xs font-medium text-[#8C9BB5]">Net Profit</div>
          <div
            className={`mt-1.5 font-mono-num text-2xl font-bold ${
              stats.totalProfit > 0
                ? 'text-[#22C55E]'
                : stats.totalProfit < 0
                ? 'text-[#EF4444]'
                : 'text-[#F3F6FC]'
            }`}
          >
            {formatCurrency(stats.totalProfit, true)}
          </div>
          <div className="mt-1 font-mono-num text-xs text-[#8C9BB5]">
            {formatCurrency(grandTotalStake)} total staked
          </div>
        </div>

        <div className="rounded-xl border border-[#232E45] bg-[#151C2B] p-4">
          <div className="text-xs font-medium text-[#8C9BB5]">Paper Bankroll</div>
          <div className="mt-1.5 font-mono-num text-2xl font-bold text-[#F3F6FC]">
            {formatCurrency(stats.currentBankroll)}
          </div>
          <div className="mt-1 font-mono-num text-xs text-[#8C9BB5]">
            Starts at $1,000.00
          </div>
        </div>
      </section>

      {/* Bankroll Over Time Chart */}
      <BankrollChart points={stats.curve} />

      {/* Nightly Stake & Profit Breakdown */}
      {nightlyTotals.length > 0 && (
        <section
          aria-label="Nightly stake and profit totals"
          className="rounded-xl border border-[#232E45] bg-[#151C2B]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232E45] px-5 py-3.5">
            <div>
              <h2 className="font-display text-lg font-bold tracking-wide text-[#F3F6FC]">
                Nightly Stake &amp; Profit Totals
              </h2>
              <p className="text-xs text-[#8C9BB5]">
                Total paper stake risked and net profit for each NBA night · Click a night to filter
                the ledger below
              </p>
            </div>
            {selectedNight && (
              <button
                type="button"
                onClick={() => setSelectedNight(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#FF8A3D]/50 bg-[#FF8A3D]/10 px-2.5 py-1 text-xs font-semibold text-[#FF8A3D] hover:bg-[#FF8A3D]/20 transition-colors whitespace-nowrap shrink-0"
              >
                <span>Night: {selectedNight}</span>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#232E45] text-[#8C9BB5]">
                  <th className="px-5 py-3 font-semibold">Night</th>
                  <th className="px-4 py-3 font-semibold text-right">Bets</th>
                  <th className="px-4 py-3 font-semibold">Record</th>
                  <th className="px-4 py-3 font-semibold text-right">Stake Total</th>
                  <th className="px-4 py-3 font-semibold text-right">Total Profit</th>
                  <th className="px-4 py-3 font-semibold text-right">ROI</th>
                  <th className="px-5 py-3 font-semibold text-right">Avg Bet Prob</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]">
                {nightlyTotals.map((night) => {
                  const isActiveNight = selectedNight === night.date;
                  return (
                    <tr
                      key={night.date}
                      className={`transition-colors ${
                        isActiveNight ? 'bg-[#1D273B]' : 'hover:bg-[#192234]'
                      }`}
                    >
                      <td className="px-5 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleSelectNight(night.date)}
                          aria-pressed={isActiveNight}
                          className={`font-mono-num font-semibold transition-colors focus-visible:outline-none focus-visible:underline ${
                            isActiveNight
                              ? 'text-[#FF8A3D]'
                              : 'text-[#F3F6FC] hover:text-[#FF8A3D]'
                          }`}
                        >
                          {night.date}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-[#CBD5E1]">
                        {night.betCount}
                      </td>
                      <td className="px-4 py-3 font-mono-num whitespace-nowrap text-[#CBD5E1]">
                        <span>
                          {night.wins}-{night.losses}-{night.pushes}
                        </span>
                        {night.pending > 0 && (
                          <span className="ml-2 text-[#8C9BB5]">({night.pending} pending)</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num font-semibold text-[#F3F6FC] whitespace-nowrap">
                        {formatCurrency(night.totalStake)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono-num font-semibold whitespace-nowrap ${
                          !night.hasSettled
                            ? 'text-[#8C9BB5]'
                            : night.totalProfit > 0
                            ? 'text-[#22C55E]'
                            : night.totalProfit < 0
                            ? 'text-[#EF4444]'
                            : 'text-[#CBD5E1]'
                        }`}
                      >
                        {night.hasSettled ? formatCurrency(night.totalProfit, true) : 'Pending'}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono-num font-semibold whitespace-nowrap ${
                          !night.hasSettled
                            ? 'text-[#8C9BB5]'
                            : night.roiPct > 0
                            ? 'text-[#22C55E]'
                            : night.roiPct < 0
                            ? 'text-[#EF4444]'
                            : 'text-[#CBD5E1]'
                        }`}
                      >
                        {night.hasSettled
                          ? `${night.roiPct > 0 ? '+' : ''}${night.roiPct.toFixed(1)}%`
                          : '—'}
                      </td>
                      <td className="px-5 py-3 text-right font-mono-num whitespace-nowrap">
                        {night.avgBetProbFromProfit !== null ? (
                          <div>
                            <div
                              className={`font-semibold ${
                                night.avgBetProbFromProfit > night.avgMarketProb
                                  ? 'text-[#22C55E]'
                                  : night.avgBetProbFromProfit < night.avgMarketProb
                                  ? 'text-[#EF4444]'
                                  : 'text-[#F3F6FC]'
                              }`}
                            >
                              {night.avgBetProbFromProfit.toFixed(1)}%
                            </div>
                            <div className="text-[11px] text-[#7B8BA6]">
                              mkt {night.avgMarketProb.toFixed(1)}%
                            </div>
                          </div>
                        ) : (
                          <div>
                            <div className="font-semibold text-[#9BA8C0]">
                              {night.avgMarketProb.toFixed(1)}%
                            </div>
                            <div className="text-[11px] text-[#7B8BA6]">mkt avg</div>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-[#2C3A57] bg-[#111827] font-semibold">
                  <td className="px-5 py-3 text-[#F3F6FC] whitespace-nowrap">
                    All Nights ({nightlyTotals.length})
                  </td>
                  <td className="px-4 py-3 text-right font-mono-num text-[#F3F6FC]">
                    {bets.length}
                  </td>
                  <td className="px-4 py-3 font-mono-num text-[#F3F6FC] whitespace-nowrap">
                    {stats.wins}-{stats.losses}-{stats.pushes}
                  </td>
                  <td className="px-4 py-3 text-right font-mono-num text-[#F3F6FC] whitespace-nowrap">
                    {formatCurrency(grandTotalStake)}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-mono-num whitespace-nowrap ${
                      stats.totalProfit > 0
                        ? 'text-[#22C55E]'
                        : stats.totalProfit < 0
                        ? 'text-[#EF4444]'
                        : 'text-[#F3F6FC]'
                    }`}
                  >
                    {formatCurrency(stats.totalProfit, true)}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-mono-num whitespace-nowrap ${
                      stats.roiPct > 0
                        ? 'text-[#22C55E]'
                        : stats.roiPct < 0
                        ? 'text-[#EF4444]'
                        : 'text-[#F3F6FC]'
                    }`}
                  >
                    {stats.roiPct > 0 ? '+' : ''}
                    {stats.roiPct.toFixed(1)}%
                  </td>
                  <td className="px-5 py-3 text-right font-mono-num whitespace-nowrap">
                    {overallProfitProb ? (
                      <span
                        className={
                          overallProfitProb.avgBetProbPct > overallProfitProb.breakEvenProbPct
                            ? 'text-[#22C55E]'
                            : overallProfitProb.avgBetProbPct < overallProfitProb.breakEvenProbPct
                            ? 'text-[#EF4444]'
                            : 'text-[#F3F6FC]'
                        }
                      >
                        {overallProfitProb.avgBetProbPct.toFixed(1)}%
                      </span>
                    ) : (
                      <span className="text-[#8C9BB5]">{overallAvgMarketProb.toFixed(1)}%</span>
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}

      {/* Daily Profit -> Avg Single-Bet Probability Function */}
      <section
        aria-label="Average bet probability from daily profit"
        className="rounded-xl border border-[#232E45] bg-[#151C2B] p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold tracking-wide text-[#F3F6FC]">
              Avg Single-Bet Probability from Daily Profit
            </h2>
            <p className="mt-0.5 text-xs text-[#8C9BB5]">
              Calculates the effective win probability of one bet directly from daily profit and
              daily stake risked.
            </p>
          </div>
          {(customProfitInput !== null ||
            customStakeInput !== null ||
            customMarketProbInput !== null) && (
            <button
              type="button"
              onClick={() => {
                setCustomProfitInput(null);
                setCustomStakeInput(null);
                setCustomMarketProbInput(null);
              }}
              className="rounded-lg border border-[#2A3752] bg-[#0D121C] px-2.5 py-1 text-xs font-semibold text-[#CBD5E1] hover:border-[#FF8A3D]/60 hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Sync to {defaultNight ? defaultNight.date : 'defaults'}
            </button>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-center">
          {/* Inputs */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:col-span-7">
            <div>
              <label
                htmlFor="daily-profit-input"
                className="block text-xs font-medium text-[#9BA8C0]"
              >
                Daily Profit ($)
              </label>
              <input
                id="daily-profit-input"
                type="number"
                step="1"
                value={activeDailyProfitStr}
                onChange={(e) => setCustomProfitInput(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#2A3752] bg-[#0D121C] px-3 py-2 font-mono-num text-sm font-semibold text-[#F3F6FC] focus:border-[#FF8A3D] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="daily-stake-input"
                className="block text-xs font-medium text-[#9BA8C0]"
              >
                Daily Stake Total ($)
              </label>
              <input
                id="daily-stake-input"
                type="number"
                min="1"
                step="1"
                value={activeDailyStakeStr}
                onChange={(e) => setCustomStakeInput(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#2A3752] bg-[#0D121C] px-3 py-2 font-mono-num text-sm font-semibold text-[#F3F6FC] focus:border-[#FF8A3D] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="avg-market-prob-input"
                className="block text-xs font-medium text-[#9BA8C0]"
              >
                Avg Market Prob (%)
              </label>
              <input
                id="avg-market-prob-input"
                type="number"
                min="1"
                max="99"
                step="0.5"
                value={activeMarketProbStr}
                onChange={(e) => setCustomMarketProbInput(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#2A3752] bg-[#0D121C] px-3 py-2 font-mono-num text-sm font-semibold text-[#F3F6FC] focus:border-[#FF8A3D] focus:outline-none"
              />
            </div>
          </div>

          {/* Computed Outputs */}
          <div className="grid grid-cols-3 gap-3 rounded-lg border border-[#232E45] bg-[#0D121C] p-3.5 lg:col-span-5">
            <div>
              <div className="text-[11px] text-[#8C9BB5]">Avg Bet Prob</div>
              <div
                className={`mt-1 font-mono-num text-xl font-bold ${
                  dailyProbResult.edgeOverBreakEvenPct > 0
                    ? 'text-[#22C55E]'
                    : dailyProbResult.edgeOverBreakEvenPct < 0
                    ? 'text-[#EF4444]'
                    : 'text-[#F3F6FC]'
                }`}
              >
                {dailyProbResult.avgBetProbPct.toFixed(1)}%
              </div>
            </div>

            <div className="border-l border-[#1E293B] pl-3">
              <div className="text-[11px] text-[#8C9BB5]">vs Break-Even</div>
              <div
                className={`mt-1 font-mono-num text-base font-bold ${
                  dailyProbResult.edgeOverBreakEvenPct > 0
                    ? 'text-[#22C55E]'
                    : dailyProbResult.edgeOverBreakEvenPct < 0
                    ? 'text-[#EF4444]'
                    : 'text-[#CBD5E1]'
                }`}
              >
                {dailyProbResult.edgeOverBreakEvenPct > 0 ? '+' : ''}
                {dailyProbResult.edgeOverBreakEvenPct.toFixed(1)} pts
              </div>
              <div className="font-mono-num text-[11px] text-[#7B8BA6]">
                BE {dailyProbResult.breakEvenProbPct.toFixed(1)}%
              </div>
            </div>

            <div className="border-l border-[#1E293B] pl-3">
              <div className="text-[11px] text-[#8C9BB5]">Daily ROI</div>
              <div
                className={`mt-1 font-mono-num text-base font-bold ${
                  dailyProbResult.dailyRoiPct > 0
                    ? 'text-[#22C55E]'
                    : dailyProbResult.dailyRoiPct < 0
                    ? 'text-[#EF4444]'
                    : 'text-[#CBD5E1]'
                }`}
              >
                {dailyProbResult.dailyRoiPct > 0 ? '+' : ''}
                {dailyProbResult.dailyRoiPct.toFixed(1)}%
              </div>
            </div>
          </div>
        </div>

        <p className="mt-3 font-mono-num text-[11px] text-[#7B8BA6]">
          Formula: Avg Bet Prob = Avg Market Prob × (1 + Daily Profit ÷ Daily Stake)
        </p>
      </section>

      {/* Paper Bets Table */}
      <section className="rounded-xl border border-[#232E45] bg-[#151C2B]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232E45] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <h2 className="font-display text-lg font-bold tracking-wide text-[#F3F6FC]">
              Paper Bets Ledger ({filteredBets.length})
            </h2>
            {selectedNight && (
              <span className="font-mono-num text-xs text-[#FF8A3D]">· {selectedNight}</span>
            )}
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-[#232E45] bg-[#0D121C] p-1">
            {STATUS_FILTERS.map((sf) => (
              <button
                key={sf.id}
                type="button"
                aria-pressed={filter === sf.id}
                onClick={() => setFilter(sf.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  filter === sf.id
                    ? 'bg-[#1F2B42] text-[#FF8A3D]'
                    : 'text-[#8C9BB5] hover:text-[#F3F6FC]'
                }`}
              >
                {sf.label}
              </button>
            ))}
          </div>
        </div>

        {bets.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-[#CBD5E1]">No paper bets logged yet.</p>
            <p className="mt-1 text-xs text-[#8C9BB5]">
              Run &ldquo;Find best bets&rdquo; on the Tonight tab to auto-log your top 5 AI picks.
            </p>
            <button
              type="button"
              onClick={onGoToTonight}
              className="mt-4 rounded-lg border border-[#2A3752] bg-[#0D121C] px-4 py-2 text-xs font-semibold text-[#F3F6FC] hover:border-[#FF8A3D]/60"
            >
              View Tonight&apos;s Slate
            </button>
          </div>
        ) : filteredBets.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#8C9BB5]">
            No paper bets matching the current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#232E45] text-[#8C9BB5]">
                  <th className="px-5 py-3 font-semibold">Game / Date</th>
                  <th className="px-4 py-3 font-semibold">Bet</th>
                  <th className="px-4 py-3 font-semibold text-right">Market Odds</th>
                  <th className="px-4 py-3 font-semibold text-right">Stake</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Profit</th>
                  <th className="px-5 py-3 font-semibold">Grading Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]">
                {filteredBets.map((bet) => (
                  <tr key={bet.id} className="hover:bg-[#192234] transition-colors">
                    <td className="px-5 py-3 whitespace-nowrap">
                      <div className="font-mono-num font-semibold text-[#E6ECF8]">{bet.game}</div>
                      <div className="font-mono-num text-[11px] text-[#7B8BA6]">
                        {bet.gameDate}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#F3F6FC]">{bet.betLabel}</div>
                      <div className="text-[11px] text-[#8C9BB5] capitalize">
                        {bet.marketType} · AI {bet.aiProb.toFixed(1)}% ({bet.edgePoints >= 0 ? '+' : ''}
                        {bet.edgePoints.toFixed(1)} pts)
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num whitespace-nowrap text-[#CBD5E1]">
                      <div>{bet.marketOdds}</div>
                      <div className="text-[11px] text-[#7B8BA6]">
                        {bet.marketProb.toFixed(1)}%
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num whitespace-nowrap font-semibold text-[#F3F6FC]">
                      ${bet.stake}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {renderStatusText(bet.status)}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono-num whitespace-nowrap font-semibold ${
                        bet.profit === null
                          ? 'text-[#7B8BA6]'
                          : bet.profit > 0
                          ? 'text-[#22C55E]'
                          : bet.profit < 0
                          ? 'text-[#EF4444]'
                          : 'text-[#CBD5E1]'
                      }`}
                    >
                      {bet.profit === null ? '—' : formatCurrency(bet.profit, true)}
                    </td>
                    <td className="px-5 py-3 text-[#9BA8C0] max-w-[260px]">
                      {bet.settlementNote || 'Awaiting final score'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
