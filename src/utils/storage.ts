import type { AIPick, PaperBet } from '../types';

const PAPER_BETS_KEY = 'linetaker_paper_bets_v1';
const LAST_PICKS_KEY = 'linetaker_last_picks_v1';

export function loadPaperBets(): PaperBet[] {
  try {
    const raw = window.localStorage.getItem(PAPER_BETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PaperBet[]) : [];
  } catch {
    return [];
  }
}

export function savePaperBets(bets: PaperBet[]): void {
  try {
    window.localStorage.setItem(PAPER_BETS_KEY, JSON.stringify(bets));
  } catch {
    // Ignore quota errors in restricted browsing modes
  }
}

export function appendPicksAsPaperBets(
  existing: PaperBet[],
  picks: AIPick[],
  generatedAt: string
): PaperBet[] {
  const batchId = `batch-${Date.now()}`;
  const newBets: PaperBet[] = picks.map((pick) => ({
    ...pick,
    id: `bet-${batchId}-${pick.rank}`,
    createdAt: generatedAt,
    status: 'pending',
    settledAt: null,
    settlementNote: null,
    profit: null,
    batchId,
  }));
  const merged = [...newBets, ...existing];
  savePaperBets(merged);
  return merged;
}

export interface StoredPicksSnapshot {
  generatedAt: string;
  picks: AIPick[];
  citations: Array<{ title: string; uri: string }>;
  aiInput: unknown;
}

export function loadLastPicks(): StoredPicksSnapshot | null {
  try {
    const raw = window.localStorage.getItem(LAST_PICKS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredPicksSnapshot;
    if (parsed && Array.isArray(parsed.picks)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLastPicks(snapshot: StoredPicksSnapshot): void {
  try {
    window.localStorage.setItem(LAST_PICKS_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage errors
  }
}

export function formatMinutesAgo(isoTimestamp: string | null, nowMs: number): string {
  if (!isoTimestamp) return 'not synced';
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(isoTimestamp).getTime()) / 1000));
  if (diffSec < 60) return 'updated <1 min ago';
  const mins = Math.floor(diffSec / 60);
  return `updated ${mins} min ago`;
}

export function formatCurrency(amount: number, showSign = false): string {
  const abs = Math.abs(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (amount < 0) return `-$${abs}`;
  if (showSign && amount > 0) return `+$${abs}`;
  return `$${abs}`;
}
