import { useState } from 'react';
import { Check, ClipboardCopy, Code2, ExternalLink, Loader2, X } from 'lucide-react';
import type { AIPick, GroundingCitation } from '../types';
import { calculateSlipTotals } from '../utils/bettingMath';
import { formatCurrency } from '../utils/storage';

interface PicksTabProps {
  picks: AIPick[];
  citations: GroundingCitation[];
  aiInput: unknown;
  generatedAt: string | null;
  findingPicks: boolean;
  picksError: string | null;
  onGoToTonight: () => void;
}

function formatSlipText(picks: AIPick[], generatedAt: string | null): string {
  const totals = calculateSlipTotals(picks);
  const header = `LineTaker Paper Slip${
    generatedAt ? ` (${new Date(generatedAt).toLocaleString()})` : ''
  }`;
  const lines = picks.map(
    (p) =>
      `#${p.rank} ${p.betLabel} (${p.game}) | Mkt ${p.marketProb.toFixed(1)}% (${p.marketOdds}) -> AI ${p.aiProb.toFixed(1)}% | Edge +${p.edgePoints.toFixed(1)} pts | Stake $${p.stake} | Take at ${p.takeAtOdds}`
  );
  const footer = `Night Stake Total: ${formatCurrency(totals.totalStake)} | Avg Bet Prob: AI ${totals.avgAiProb.toFixed(1)}% (Mkt ${totals.avgMarketProb.toFixed(1)}%) | Est. EV: ${formatCurrency(totals.totalExpectedValue, true)} | Potential Profit (if all hit): ${formatCurrency(totals.maxPotentialProfit, true)}`;
  return `${header}\n${'-'.repeat(48)}\n${lines.join('\n')}\n${'-'.repeat(48)}\n${footer}\nPaper betting only.`;
}

function confidenceLabel(level: AIPick['confidence']): { text: string; className: string } {
  if (level === 'high') return { text: 'High confidence', className: 'text-[#22C55E]' };
  if (level === 'medium') return { text: 'Medium confidence', className: 'text-[#FF8A3D]' };
  return { text: 'Low confidence', className: 'text-[#9BA8C0]' };
}

export function PicksTab({
  picks,
  citations,
  aiInput,
  generatedAt,
  findingPicks,
  picksError,
  onGoToTonight,
}: PicksTabProps) {
  const [showInputModal, setShowInputModal] = useState(false);
  const [copiedSlip, setCopiedSlip] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);

  const slipTotals = calculateSlipTotals(picks);

  async function handleCopySlip() {
    if (picks.length === 0) return;
    try {
      await navigator.clipboard.writeText(formatSlipText(picks, generatedAt));
      setCopiedSlip(true);
      setTimeout(() => setCopiedSlip(false), 2000);
    } catch {
      // Clipboard API fallback ignored silently
    }
  }

  async function handleCopyJson() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(aiInput, null, 2));
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      // Ignore
    }
  }

  if (findingPicks) {
    return (
      <div className="rounded-xl border border-[#232E45] bg-[#151C2B] p-12 text-center">
        <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#FF8A3D]" aria-hidden="true" />
        <h2 className="mt-4 font-display text-2xl font-bold tracking-wide text-[#F3F6FC]">
          Evaluating Live Markets &amp; Breaking News
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[#9BA8C0]">
          Gemini is comparing Polymarket implied probabilities against team records, ESPN injury
          reports, and today&apos;s lineup news to rank your top 5 plays.
        </p>
      </div>
    );
  }

  if (picks.length === 0) {
    return (
      <div className="rounded-xl border border-[#232E45] bg-[#151C2B] p-10 text-center">
        <h2 className="font-display text-2xl font-bold tracking-wide text-[#F3F6FC]">
          No AI Picks Generated Yet
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[#9BA8C0]">
          Select tonight&apos;s games, choose your bet types, stake range, and risk level on the
          Tonight tab, then run &ldquo;Find best bets&rdquo;.
        </p>
        {picksError && (
          <p role="alert" className="mx-auto mt-3 max-w-md text-xs text-[#FCA5A5]">
            {picksError}
          </p>
        )}
        <button
          type="button"
          onClick={onGoToTonight}
          className="mt-5 rounded-lg bg-[#FF8A3D] px-4 py-2.5 text-sm font-semibold text-[#0D121C] hover:bg-[#FF9C59] transition-colors"
        >
          Go to Tonight&apos;s Slate
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-wide text-[#F3F6FC]">
            Top {picks.length} AI Picks
          </h1>
          <p className="mt-0.5 text-xs text-[#8C9BB5]">
            {generatedAt ? `Generated ${new Date(generatedAt).toLocaleTimeString()}` : 'Latest run'}
            <span aria-hidden="true"> · </span>
            <span className="text-[#22C55E]">Auto-saved as paper bets</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowInputModal(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-[#2A3752] bg-[#151C2B] px-3.5 py-2 text-xs font-semibold text-[#E6ECF8] hover:border-[#42557A] transition-colors whitespace-nowrap shrink-0"
          >
            <Code2 className="h-4 w-4 text-[#9BA8C0]" aria-hidden="true" />
            <span>What the AI saw</span>
          </button>

          <button
            type="button"
            onClick={handleCopySlip}
            className="inline-flex items-center gap-2 rounded-lg bg-[#FF8A3D] px-3.5 py-2 text-xs font-bold text-[#0D121C] hover:bg-[#FF9C59] transition-colors whitespace-nowrap shrink-0"
          >
            {copiedSlip ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>Copied slip</span>
              </>
            ) : (
              <>
                <ClipboardCopy className="h-4 w-4" aria-hidden="true" />
                <span>Copy slip</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Tonight's Slip Totals Strip */}
      <section
        aria-label="Tonight's slip totals"
        className="grid grid-cols-1 gap-3 rounded-xl border border-[#232E45] bg-[#151C2B] p-4 sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-[#232E45]"
      >
        <div>
          <div className="text-xs text-[#8C9BB5]">Tonight&apos;s Stake Total</div>
          <div className="mt-1 font-mono-num text-xl font-bold text-[#F3F6FC]">
            {formatCurrency(slipTotals.totalStake)}
          </div>
          <div className="text-[11px] text-[#7B8BA6]">Across {picks.length} ranked picks</div>
        </div>
        <div className="lg:pl-4">
          <div className="text-xs text-[#8C9BB5]">Total Potential Profit</div>
          <div className="mt-1 font-mono-num text-xl font-bold text-[#22C55E]">
            {formatCurrency(slipTotals.maxPotentialProfit, true)}
          </div>
          <div className="text-[11px] text-[#7B8BA6]">Net profit if all {picks.length} hit</div>
        </div>
        <div className="lg:pl-4">
          <div className="text-xs text-[#8C9BB5]">Combined Expected Value</div>
          <div
            className={`mt-1 font-mono-num text-xl font-bold ${
              slipTotals.totalExpectedValue >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'
            }`}
          >
            {formatCurrency(slipTotals.totalExpectedValue, true)}
          </div>
          <div className="text-[11px] text-[#7B8BA6]">Model-projected nightly edge</div>
        </div>
        <div className="lg:pl-4">
          <div className="text-xs text-[#8C9BB5]">Avg Bet Probability</div>
          <div className="mt-1 font-mono-num text-xl font-bold text-[#FF8A3D]">
            {slipTotals.avgAiProb.toFixed(1)}%
          </div>
          <div className="font-mono-num text-[11px] text-[#7B8BA6]">
            Market avg {slipTotals.avgMarketProb.toFixed(1)}%
          </div>
        </div>
      </section>

      {/* Grounding News Citations */}
      {citations.length > 0 && (
        <div className="rounded-xl border border-[#232E45] bg-[#151C2B] px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
            <span className="font-semibold text-[#9BA8C0]">News sources cited by Gemini:</span>
            {citations.map((cite) => (
              <a
                key={cite.uri}
                href={cite.uri}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#FF8A3D] hover:underline"
              >
                <span className="max-w-[220px] truncate">{cite.title}</span>
                <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Ranked Pick Cards #1-#5 */}
      <div className="space-y-4">
        {picks.map((pick) => {
          const conf = confidenceLabel(pick.confidence);
          const positiveEdge = pick.edgePoints >= 0;

          return (
            <article
              key={pick.id}
              className="rounded-xl border border-[#232E45] bg-[#151C2B] p-5"
            >
              {/* Card Header */}
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-baseline gap-3 min-w-0">
                  <span className="font-display text-2xl font-bold text-[#FF8A3D] shrink-0">
                    #{pick.rank}
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-lg font-bold text-[#F3F6FC] leading-snug">
                      {pick.betLabel}
                    </h2>
                    <p className="mt-0.5 text-xs text-[#8C9BB5]">
                      <span className="font-mono-num font-semibold text-[#CBD5E1]">
                        {pick.game}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span className="capitalize">{pick.marketType}</span>
                      <span aria-hidden="true"> · </span>
                      <span className={`font-semibold ${conf.className}`}>{conf.text}</span>
                    </p>
                  </div>
                </div>

                <div className="text-right font-mono-num shrink-0">
                  <div className="text-xs text-[#8C9BB5]">Paper Stake</div>
                  <div className="text-lg font-bold text-[#F3F6FC]">${pick.stake}</div>
                </div>
              </div>

              {/* Metrics Strip */}
              <div className="mt-4 grid grid-cols-2 gap-3 border-y border-[#232E45] py-3.5 sm:grid-cols-5">
                <div>
                  <div className="text-[11px] text-[#8C9BB5]">Market Prob</div>
                  <div className="mt-0.5 font-mono-num text-sm font-semibold text-[#E6ECF8]">
                    {pick.marketProb.toFixed(1)}%{' '}
                    <span className="text-xs font-normal text-[#8C9BB5]">({pick.marketOdds})</span>
                  </div>
                </div>

                <div>
                  <div className="text-[11px] text-[#8C9BB5]">AI Prob</div>
                  <div className="mt-0.5 font-mono-num text-sm font-semibold text-[#F3F6FC]">
                    {pick.aiProb.toFixed(1)}%
                  </div>
                </div>

                <div>
                  <div className="text-[11px] text-[#8C9BB5]">Edge</div>
                  <div
                    className={`mt-0.5 font-mono-num text-sm font-semibold ${
                      positiveEdge ? 'text-[#22C55E]' : 'text-[#EF4444]'
                    }`}
                  >
                    {positiveEdge ? '+' : ''}
                    {pick.edgePoints.toFixed(1)} pts
                  </div>
                </div>

                <div>
                  <div className="text-[11px] text-[#8C9BB5]">Expected Value</div>
                  <div
                    className={`mt-0.5 font-mono-num text-sm font-semibold ${
                      pick.expectedValueDollars >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'
                    }`}
                  >
                    {formatCurrency(pick.expectedValueDollars, true)}{' '}
                    <span className="text-xs font-normal">
                      ({pick.expectedValuePct >= 0 ? '+' : ''}
                      {pick.expectedValuePct.toFixed(1)}%)
                    </span>
                  </div>
                </div>

                <div>
                  <div className="text-[11px] text-[#8C9BB5]">Take At (Worst Odds)</div>
                  <div className="mt-0.5 font-mono-num text-sm font-semibold text-[#FF8A3D]">
                    {pick.takeAtOdds}
                  </div>
                </div>
              </div>

              {/* Pros & Cons */}
              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <h3 className="text-xs font-semibold text-[#22C55E]">Pros</h3>
                  <ul className="mt-2 space-y-1.5 text-sm text-[#D7E0F0]">
                    {pick.pros.map((pro, i) => (
                      <li key={i} className="flex gap-2 leading-relaxed">
                        <span aria-hidden="true" className="text-[#22C55E] font-bold">
                          +
                        </span>
                        <span>{pro}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-[#F87171]">Cons</h3>
                  <ul className="mt-2 space-y-1.5 text-sm text-[#CBD5E1]">
                    {pick.cons.map((con, i) => (
                      <li key={i} className="flex gap-2 leading-relaxed">
                        <span aria-hidden="true" className="text-[#F87171] font-bold">
                          −
                        </span>
                        <span>{con}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {pick.newsNote && (
                <p className="mt-3 border-t border-[#232E45] pt-2.5 text-xs text-[#9BA8C0]">
                  <strong className="font-semibold text-[#FF8A3D]">News check:</strong>{' '}
                  {pick.newsNote}
                </p>
              )}
            </article>
          );
        })}
      </div>

      {/* "What the AI saw" Modal */}
      {showInputModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ai-saw-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={() => setShowInputModal(false)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl border border-[#26324A] bg-[#151C2B] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#232E45] px-5 py-4">
              <div>
                <h2
                  id="ai-saw-title"
                  className="font-display text-xl font-bold tracking-wide text-[#F3F6FC]"
                >
                  What the AI Saw
                </h2>
                <p className="text-xs text-[#8C9BB5]">
                  Exact live NBA, Polymarket, and ESPN payload sent to Gemini.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="rounded-lg border border-[#2A3752] bg-[#0D121C] px-3 py-1.5 text-xs font-semibold text-[#D7E0F0] hover:border-[#FF8A3D]/60"
                >
                  {copiedJson ? 'Copied JSON' : 'Copy JSON'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowInputModal(false)}
                  aria-label="Close What the AI saw dialog"
                  className="rounded-lg p-1.5 text-[#8C9BB5] hover:bg-[#1F293D] hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-5">
              <pre className="font-mono-num text-xs leading-relaxed text-[#CBD5E1] whitespace-pre-wrap break-words">
                {JSON.stringify(aiInput, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
