import { useState } from 'react';
import { CheckCircle2, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import type { BetStatus, PaperBet } from '../types';
import { calculateBankrollStats, STARTING_BANKROLL } from '../utils/bettingMath';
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
  const [confirmClear, setConfirmClear] = useState(false);

  const stats = calculateBankrollStats(bets, STARTING_BANKROLL);
  const filteredBets =
    filter === 'all' ? bets : bets.filter((b) => b.status === filter);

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
          <div className="mt-1 text-xs text-[#8C9BB5]">Paper P&amp;L</div>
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

      {/* Paper Bets Table */}
      <section className="rounded-xl border border-[#232E45] bg-[#151C2B]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232E45] px-5 py-3.5">
          <h2 className="font-display text-lg font-bold tracking-wide text-[#F3F6FC]">
            Paper Bets Ledger ({bets.length})
          </h2>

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
            No paper bets with status &ldquo;{filter}&rdquo;.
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
