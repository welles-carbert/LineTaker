import { X } from 'lucide-react';

interface AboutModalProps {
  open: boolean;
  onClose: () => void;
}

export function AboutModal({ open, onClose }: AboutModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-[#26324A] bg-[#151C2B] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#232E45]">
          <div>
            <h2
              id="about-modal-title"
              className="font-display text-2xl font-bold tracking-wide text-[#F3F6FC]"
            >
              How LineTaker Works
            </h2>
            <p className="mt-1 text-sm text-[#9BA8C0]">
              Real-time NBA paper betting analytics with zero account setup.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close About dialog"
            className="rounded-lg p-1.5 text-[#8C9BB5] hover:bg-[#1F293D] hover:text-[#F3F6FC] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A3D]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <ol className="mt-5 space-y-4 text-sm leading-relaxed text-[#D7E0F0]">
          <li className="flex gap-3">
            <span className="font-mono-num shrink-0 font-semibold text-[#FF8A3D]">01.</span>
            <div>
              <strong className="font-semibold text-[#F3F6FC]">Live data</strong> — Fetches
              tonight&apos;s NBA scoreboard, team records, tip times, Polymarket betting lines,
              and ESPN injury reports directly on the server. If a feed fails, LineTaker shows
              the real error and never invents fallback odds or scores.
            </div>
          </li>
          <li className="flex gap-3">
            <span className="font-mono-num shrink-0 font-semibold text-[#FF8A3D]">02.</span>
            <div>
              <strong className="font-semibold text-[#F3F6FC]">AI analysis</strong> — Sends
              your selected games, active market lines, stake range, and risk level to Gemini
              (with Google Search grounding for late rest and lineup news) to rank the top 5
              positive-edge plays strictly from real markets.
            </div>
          </li>
          <li className="flex gap-3">
            <span className="font-mono-num shrink-0 font-semibold text-[#FF8A3D]">03.</span>
            <div>
              <strong className="font-semibold text-[#F3F6FC]">
                Paper bets graded on real results
              </strong>{' '}
              — Every pick is automatically logged to your browser&apos;s paper bankroll
              (starting at $1,000) and graded Won, Lost, or Push against official final NBA
              scores and player box scores.
            </div>
          </li>
        </ol>

        <div className="mt-6 flex items-center justify-between border-t border-[#232E45] pt-4">
          <p className="text-xs text-[#8C9BB5]">
            Paper betting only. No real money or sportsbook connections.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#FF8A3D] px-4 py-2 text-sm font-semibold text-[#0D121C] hover:bg-[#FF9C59] transition-colors whitespace-nowrap shrink-0"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
