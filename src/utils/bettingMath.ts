import type { PaperBet, StakeRange } from '../types.ts';

export const STARTING_BANKROLL = 1000;

export const STAKE_RANGES: Record<StakeRange, [number, number]> = {
  '$1-10': [1, 10],
  '$10-20': [10, 20],
  '$20-30': [20, 30],
  '$30-40': [30, 40],
  '$40-50': [40, 50],
};

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Converts an implied probability (0..1) into standard American odds string.
 */
export function probToAmericanOdds(prob: number): string {
  const p = clamp(prob, 0.01, 0.99);
  if (p >= 0.5) {
    const odds = Math.round((-p / (1 - p)) * 100);
    return `${odds}`;
  }
  const odds = Math.round(((1 - p) / p) * 100);
  return `+${odds}`;
}

/**
 * Computes the worst American odds still worth taking given AI true probability (%)
 * and current market probability (%). Leaves a modest 1.5 percentage point margin
 * when edge allows so every take-at price remains positive EV.
 */
export function computeTakeAtOdds(aiProbPct: number, marketProbPct: number): string {
  const ai = clamp(aiProbPct, 2, 98);
  const mkt = clamp(marketProbPct, 1, 99);
  const edge = ai - mkt;
  const thresholdProbPct = edge > 2 ? ai - 1.5 : ai > mkt ? (ai + mkt) / 2 : ai;
  return probToAmericanOdds(clamp(thresholdProbPct, 1, 99) / 100);
}

/**
 * Computes expected value percentage and dollar EV for a stake placed at marketProbPct
 * when true probability is aiProbPct.
 */
export function computeExpectedValue(
  aiProbPct: number,
  marketProbPct: number,
  stake: number
): { expectedValuePct: number; expectedValueDollars: number } {
  const pAi = clamp(aiProbPct, 1, 99) / 100;
  const pMkt = clamp(marketProbPct, 1, 99) / 100;
  const evRatio = pAi / pMkt - 1;
  return {
    expectedValuePct: Number((evRatio * 100).toFixed(1)),
    expectedValueDollars: Number((stake * evRatio).toFixed(2)),
  };
}

/**
 * Computes settled paper-bet profit for a win, loss, or push based on Polymarket
 * decimal payout (1 / marketProb).
 */
export function computeSettledProfit(
  status: 'won' | 'lost' | 'push',
  stake: number,
  marketProbPct: number
): number {
  if (status === 'push') return 0;
  if (status === 'lost') return Number((-stake).toFixed(2));
  const pMkt = clamp(marketProbPct, 1, 99) / 100;
  const netProfit = stake * (1 / pMkt - 1);
  return Number(netProfit.toFixed(2));
}

/**
 * Scales stake monotonically inside the user's chosen range so bigger edge = bigger stake.
 */
export function scaleStakeForEdge(
  edgePoints: number,
  range: StakeRange,
  allEdges: number[]
): number {
  const [min, max] = STAKE_RANGES[range] ?? [10, 20];
  if (allEdges.length === 0) {
    return Number(((min + max) / 2).toFixed(2));
  }
  const minEdge = Math.min(...allEdges);
  const maxEdge = Math.max(...allEdges);

  let ratio: number;
  if (maxEdge - minEdge < 0.25) {
    // If all edges are nearly identical, scale relative to a 10-point cap
    ratio = clamp(edgePoints / 12, 0.2, 0.9);
  } else {
    ratio = clamp((edgePoints - minEdge) / (maxEdge - minEdge), 0, 1);
    // Keep top pick near max and smallest pick slightly above min if edge > 0
    ratio = 0.15 + ratio * 0.85;
  }

  const raw = min + ratio * (max - min);
  // Round to nearest whole dollar within [min, max]
  return clamp(Math.round(raw), min, max);
}

export interface BankrollPoint {
  index: number;
  label: string;
  timestamp: string;
  bankroll: number;
  delta: number;
  betLabel: string;
}

export interface BankrollStats {
  wins: number;
  losses: number;
  pushes: number;
  pending: number;
  totalSettledStake: number;
  totalProfit: number;
  roiPct: number;
  currentBankroll: number;
  curve: BankrollPoint[];
}

export function calculateBankrollStats(
  bets: PaperBet[],
  startingBankroll = STARTING_BANKROLL
): BankrollStats {
  let wins = 0;
  let losses = 0;
  let pushes = 0;
  let pending = 0;
  let totalSettledStake = 0;
  let totalProfit = 0;

  const settled = bets
    .filter((b) => b.status !== 'pending')
    .sort((a, b) => {
      const ta = new Date(a.settledAt ?? a.createdAt).getTime();
      const tb = new Date(b.settledAt ?? b.createdAt).getTime();
      return ta - tb;
    });

  for (const bet of bets) {
    if (bet.status === 'pending') {
      pending++;
    } else if (bet.status === 'won') {
      wins++;
    } else if (bet.status === 'lost') {
      losses++;
    } else if (bet.status === 'push') {
      pushes++;
    }
  }

  let running = startingBankroll;
  const curve: BankrollPoint[] = [
    {
      index: 0,
      label: 'Start',
      timestamp: bets.length > 0 ? bets[bets.length - 1].createdAt : new Date().toISOString(),
      bankroll: startingBankroll,
      delta: 0,
      betLabel: 'Starting bankroll',
    },
  ];

  settled.forEach((bet, idx) => {
    const profit =
      typeof bet.profit === 'number'
        ? bet.profit
        : computeSettledProfit(
            bet.status === 'pending' ? 'push' : bet.status,
            bet.stake,
            bet.marketProb
          );
    totalSettledStake += bet.stake;
    totalProfit += profit;
    running = Number((running + profit).toFixed(2));
    curve.push({
      index: idx + 1,
      label: `#${idx + 1}`,
      timestamp: bet.settledAt ?? bet.createdAt,
      bankroll: running,
      delta: Number(profit.toFixed(2)),
      betLabel: bet.betLabel,
    });
  });

  const roiPct =
    totalSettledStake > 0
      ? Number(((totalProfit / totalSettledStake) * 100).toFixed(1))
      : 0;

  return {
    wins,
    losses,
    pushes,
    pending,
    totalSettledStake: Number(totalSettledStake.toFixed(2)),
    totalProfit: Number(totalProfit.toFixed(2)),
    roiPct,
    currentBankroll: Number((startingBankroll + totalProfit).toFixed(2)),
    curve,
  };
}

export interface AvgBetProbResult {
  avgBetProbPct: number;
  breakEvenProbPct: number;
  edgeOverBreakEvenPct: number;
  dailyRoiPct: number;
}

/**
 * Computes the effective average win probability of a single bet as a function of
 * daily profit, daily stake risked, and the average market implied probability (%).
 * Formula: p_avg = avgMarketProb * (1 + dailyProfit / dailyStake), clamped to [0, 100].
 */
export function calculateAvgBetProbFromDailyProfit(
  dailyProfit: number,
  dailyStake: number,
  avgMarketProbPct = 50
): AvgBetProbResult {
  const baseline = clamp(avgMarketProbPct, 1, 99);
  if (!Number.isFinite(dailyStake) || dailyStake <= 0) {
    return {
      avgBetProbPct: Number(baseline.toFixed(1)),
      breakEvenProbPct: Number(baseline.toFixed(1)),
      edgeOverBreakEvenPct: 0,
      dailyRoiPct: 0,
    };
  }
  const roiRatio = dailyProfit / dailyStake;
  const rawProb = baseline * (1 + roiRatio);
  const avgBetProbPct = Number(clamp(rawProb, 0, 100).toFixed(1));
  const breakEvenProbPct = Number(baseline.toFixed(1));

  return {
    avgBetProbPct,
    breakEvenProbPct,
    edgeOverBreakEvenPct: Number((avgBetProbPct - breakEvenProbPct).toFixed(1)),
    dailyRoiPct: Number((roiRatio * 100).toFixed(1)),
  };
}

export interface NightlySummary {
  date: string;
  betCount: number;
  wins: number;
  losses: number;
  pushes: number;
  pending: number;
  totalStake: number;
  settledStake: number;
  totalProfit: number;
  roiPct: number;
  hasSettled: boolean;
  avgMarketProb: number;
  avgAiProb: number;
  avgBetProbFromProfit: number | null;
}

/**
 * Groups paper bets by gameDate (each night), sorted most recent night first,
 * computing total stake risked, settled stake, W-L-P record, total profit, ROI,
 * and profit-derived average single-bet probability.
 */
export function calculateNightlyTotals(bets: PaperBet[]): NightlySummary[] {
  const map = new Map<string, PaperBet[]>();

  for (const bet of bets) {
    const key = bet.gameDate || bet.createdAt.slice(0, 10) || 'Unknown';
    const list = map.get(key) ?? [];
    list.push(bet);
    map.set(key, list);
  }

  const summaries: NightlySummary[] = [];

  for (const [date, nightBets] of map.entries()) {
    let wins = 0;
    let losses = 0;
    let pushes = 0;
    let pending = 0;
    let totalStake = 0;
    let settledStake = 0;
    let totalProfit = 0;
    let weightedMarketProb = 0;
    let weightedAiProb = 0;
    let settledWeightedMarketProb = 0;

    for (const bet of nightBets) {
      totalStake += bet.stake;
      weightedMarketProb += bet.stake * bet.marketProb;
      weightedAiProb += bet.stake * bet.aiProb;

      if (bet.status === 'pending') {
        pending++;
      } else {
        if (bet.status === 'won') wins++;
        else if (bet.status === 'lost') losses++;
        else if (bet.status === 'push') pushes++;

        settledStake += bet.stake;
        settledWeightedMarketProb += bet.stake * bet.marketProb;
        const profit =
          typeof bet.profit === 'number'
            ? bet.profit
            : computeSettledProfit(bet.status, bet.stake, bet.marketProb);
        totalProfit += profit;
      }
    }

    const hasSettled = wins + losses + pushes > 0;
    const roiPct =
      settledStake > 0 ? Number(((totalProfit / settledStake) * 100).toFixed(1)) : 0;
    const avgMarketProb =
      totalStake > 0 ? Number((weightedMarketProb / totalStake).toFixed(1)) : 50;
    const avgAiProb =
      totalStake > 0 ? Number((weightedAiProb / totalStake).toFixed(1)) : 50;
    const settledAvgMarketProb =
      settledStake > 0 ? settledWeightedMarketProb / settledStake : avgMarketProb;
    const avgBetProbFromProfit =
      hasSettled && settledStake > 0
        ? calculateAvgBetProbFromDailyProfit(totalProfit, settledStake, settledAvgMarketProb)
            .avgBetProbPct
        : null;

    summaries.push({
      date,
      betCount: nightBets.length,
      wins,
      losses,
      pushes,
      pending,
      totalStake: Number(totalStake.toFixed(2)),
      settledStake: Number(settledStake.toFixed(2)),
      totalProfit: Number(totalProfit.toFixed(2)),
      roiPct,
      hasSettled,
      avgMarketProb,
      avgAiProb,
      avgBetProbFromProfit,
    });
  }

  // Most recent night first
  summaries.sort((a, b) => b.date.localeCompare(a.date));
  return summaries;
}

export interface SlipTotals {
  totalStake: number;
  totalExpectedValue: number;
  maxPotentialProfit: number;
  avgMarketProb: number;
  avgAiProb: number;
}

export function calculateSlipTotals(
  picks: Array<{
    stake: number;
    marketProb: number;
    aiProb?: number;
    expectedValueDollars: number;
  }>
): SlipTotals {
  let totalStake = 0;
  let totalExpectedValue = 0;
  let maxPotentialProfit = 0;
  let sumMarketProb = 0;
  let sumAiProb = 0;

  for (const p of picks) {
    totalStake += p.stake;
    totalExpectedValue += p.expectedValueDollars;
    maxPotentialProfit += computeSettledProfit('won', p.stake, p.marketProb);
    sumMarketProb += p.marketProb;
    sumAiProb += typeof p.aiProb === 'number' ? p.aiProb : p.marketProb;
  }

  const count = picks.length;
  return {
    totalStake: Number(totalStake.toFixed(2)),
    totalExpectedValue: Number(totalExpectedValue.toFixed(2)),
    maxPotentialProfit: Number(maxPotentialProfit.toFixed(2)),
    avgMarketProb: count > 0 ? Number((sumMarketProb / count).toFixed(1)) : 0,
    avgAiProb: count > 0 ? Number((sumAiProb / count).toFixed(1)) : 0,
  };
}


