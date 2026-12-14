import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAvgBetProbFromDailyProfit,
  calculateBankrollStats,
  calculateNightlyTotals,
  calculateSlipTotals,
  computeExpectedValue,
  computeSettledProfit,
  computeTakeAtOdds,
  probToAmericanOdds,
  scaleStakeForEdge,
} from './bettingMath';
import {
  doesPolymarketEventMatchGame,
  parseEspnInjuries,
  parsePolymarketEventMarkets,
  resolveTeamTricode,
} from './parsers';
import {
  gradePaperBet,
  parseEspnBoxscore,
  parseNbaBoxscore,
  type BoxscoreGame,
} from './grading';
import type { PaperBet } from '../types';

test('probToAmericanOdds converts favorite, coinflip, and underdog accurately', () => {
  assert.equal(probToAmericanOdds(0.5), '-100');
  assert.equal(probToAmericanOdds(0.6), '-150');
  assert.equal(probToAmericanOdds(0.4), '+150');
  assert.equal(probToAmericanOdds(0.75), '-300');
});

test('computeExpectedValue and computeTakeAtOdds calculate positive EV and threshold odds', () => {
  const ev = computeExpectedValue(60, 50, 20);
  assert.equal(ev.expectedValuePct, 20);
  assert.equal(ev.expectedValueDollars, 4);

  // Market 50% (-100), AI 60% (-150) => threshold 58.5% => -141
  assert.equal(computeTakeAtOdds(60, 50), '-141');
});

test('scaleStakeForEdge assigns larger stakes to bigger edges within chosen range', () => {
  const edges = [2.0, 5.0, 9.0];
  const small = scaleStakeForEdge(2.0, '$10-20', edges);
  const mid = scaleStakeForEdge(5.0, '$10-20', edges);
  const big = scaleStakeForEdge(9.0, '$10-20', edges);

  assert.ok(small >= 10 && small <= 20);
  assert.ok(big >= 10 && big <= 20);
  assert.ok(big > mid && mid > small);
});

test('parsePolymarketEventMarkets keeps only allowed sportsMarketTypes and parses JSON strings', () => {
  const markets = parsePolymarketEventMarkets({
    slug: 'nba-bos-lal-2026-12-13',
    title: 'Celtics vs. Lakers',
    markets: [
      {
        id: 'm1',
        question: 'Celtics vs. Lakers',
        outcomes: '["Celtics", "Lakers"]',
        outcomePrices: '["0.60", "0.40"]',
        sportsMarketType: 'moneyline',
      },
      {
        id: 'm2',
        question: 'LeBron James: Points O/U 25.5',
        outcomes: '["Over", "Under"]',
        outcomePrices: '["0.52", "0.48"]',
        sportsMarketType: 'points',
        line: 25.5,
      },
      {
        id: 'm3',
        question: 'First Basket Scorer',
        outcomes: '["Yes", "No"]',
        outcomePrices: '["0.20", "0.80"]',
        sportsMarketType: 'first_basket',
      },
      {
        id: 'm4',
        question: 'Closed Spread',
        outcomes: '["Celtics", "Lakers"]',
        outcomePrices: '["1", "0"]',
        sportsMarketType: 'spreads',
        closed: true,
      },
    ],
  });

  assert.equal(markets.length, 2);
  assert.equal(markets[0].marketType, 'moneyline');
  assert.equal(markets[0].outcomes[0].americanOdds, '-150');
  assert.equal(markets[1].marketType, 'points');
  assert.equal(markets[1].playerName, 'LeBron James');
  assert.equal(markets[1].line, 25.5);
});

test('doesPolymarketEventMatchGame matches by slug or team names and rejects wrong dates', () => {
  const away = { teamId: 1, tricode: 'BOS', name: 'Celtics', city: 'Boston', wins: 20, losses: 5, score: 0 };
  const home = { teamId: 2, tricode: 'LAL', name: 'Lakers', city: 'Los Angeles', wins: 15, losses: 10, score: 0 };

  assert.equal(
    doesPolymarketEventMatchGame({ slug: 'nba-bos-lal-2026-12-13', title: 'Celtics vs. Lakers' }, away, home, '2026-12-13'),
    true
  );
  assert.equal(
    doesPolymarketEventMatchGame({ slug: 'nba-bos-lal-2026-12-10', title: 'Celtics vs. Lakers' }, away, home, '2026-12-13'),
    false
  );
  assert.equal(
    doesPolymarketEventMatchGame({ slug: 'celtics-at-lakers', title: 'Boston Celtics at Los Angeles Lakers' }, away, home, '2026-12-13'),
    true
  );
});

test('parseEspnInjuries maps team names to NBA tricodes cleanly', () => {
  assert.equal(resolveTeamTricode('LA Clippers'), 'LAC');
  assert.equal(resolveTeamTricode('Los Angeles Lakers'), 'LAL');
  const map = parseEspnInjuries({
    injuries: [
      {
        displayName: 'Boston Celtics',
        injuries: [
          {
            status: 'Out',
            athlete: { displayName: 'Kristaps Porzingis', position: { abbreviation: 'C' } },
            details: { type: 'Knee', detail: 'Soreness' },
          },
        ],
      },
    ],
  });

  assert.equal(map.BOS.length, 1);
  assert.equal(map.BOS[0].playerName, 'Kristaps Porzingis');
  assert.equal(map.BOS[0].status, 'Out');
});

const SAMPLE_BOXSCORE: BoxscoreGame = {
  gameId: '0022600100',
  gameStatus: 3,
  awayTeam: {
    tricode: 'BOS',
    name: 'Celtics',
    score: 112,
    players: [
      { name: 'Jayson Tatum', points: 31, rebounds: 9, assists: 5, played: true },
    ],
  },
  homeTeam: {
    tricode: 'LAL',
    name: 'Lakers',
    score: 108,
    players: [
      { name: 'LeBron James', points: 27, rebounds: 8, assists: 10, played: true },
      { name: 'Anthony Davis', points: 0, rebounds: 0, assists: 0, played: false },
    ],
  },
};

function makeBet(overrides: Partial<PaperBet>): PaperBet {
  return {
    id: 'bet-1',
    rank: 1,
    betLabel: 'Celtics ML',
    game: 'BOS @ LAL',
    gameId: '0022600100',
    gameDate: '2026-12-13',
    awayTricode: 'BOS',
    homeTricode: 'LAL',
    marketId: 'm1',
    marketQuestion: 'Celtics vs. Lakers',
    marketType: 'moneyline',
    outcomeLabel: 'Celtics',
    line: null,
    playerName: null,
    teamTricode: 'BOS',
    marketProb: 50,
    marketOdds: '-100',
    aiProb: 58,
    edgePoints: 8,
    expectedValuePct: 16,
    expectedValueDollars: 3.2,
    confidence: 'high',
    stake: 20,
    takeAtOdds: '-130',
    pros: ['Strong net rating'],
    cons: ['Road back-to-back'],
    createdAt: '2026-12-13T18:00:00Z',
    status: 'pending',
    settledAt: null,
    settlementNote: null,
    profit: null,
    batchId: 'batch-1',
    ...overrides,
  };
}

test('gradePaperBet settles moneyline, spread, total, and player props accurately', () => {
  // Moneyline win
  const ml = gradePaperBet(makeBet({}), SAMPLE_BOXSCORE);
  assert.ok(ml);
  assert.equal(ml.status, 'won');
  assert.equal(ml.profit, 20);
  assert.match(ml.settlementNote, /112-108/);

  // Spread loss (BOS -4.5 won by 4)
  const sp = gradePaperBet(
    makeBet({
      marketType: 'spreads',
      betLabel: 'BOS -4.5',
      outcomeLabel: 'Celtics -4.5',
      line: -4.5,
      teamTricode: 'BOS',
    }),
    SAMPLE_BOXSCORE
  );
  assert.ok(sp);
  assert.equal(sp.status, 'lost');
  assert.equal(sp.profit, -20);

  // Total push (220 == 220)
  const tot = gradePaperBet(
    makeBet({
      marketType: 'totals',
      betLabel: 'Over 220',
      outcomeLabel: 'Over',
      line: 220,
    }),
    SAMPLE_BOXSCORE
  );
  assert.ok(tot);
  assert.equal(tot.status, 'push');
  assert.equal(tot.profit, 0);

  // Player points win (LeBron 27 > 25.5)
  const pts = gradePaperBet(
    makeBet({
      marketType: 'points',
      betLabel: 'LeBron James Over 25.5 Points',
      outcomeLabel: 'Over',
      playerName: 'LeBron James',
      line: 25.5,
    }),
    SAMPLE_BOXSCORE
  );
  assert.ok(pts);
  assert.equal(pts.status, 'won');
  assert.equal(pts.settlementNote, 'LeBron James: 27 pts, line 25.5');

  // DNP player pushes
  const dnp = gradePaperBet(
    makeBet({
      marketType: 'rebounds',
      betLabel: 'Anthony Davis Over 11.5 Rebounds',
      outcomeLabel: 'Over',
      playerName: 'Anthony Davis',
      line: 11.5,
    }),
    SAMPLE_BOXSCORE
  );
  assert.ok(dnp);
  assert.equal(dnp.status, 'push');
});

test('parseNbaBoxscore parses raw NBA CDN payload', () => {
  const parsed = parseNbaBoxscore({
    game: {
      gameId: '0022600100',
      gameStatus: 3,
      awayTeam: {
        teamTricode: 'BOS',
        teamName: 'Celtics',
        score: 112,
        players: [
          { name: 'Jayson Tatum', played: '1', statistics: { points: 31, reboundsTotal: 9, assists: 5, minutes: 'PT36M00.00S' } },
        ],
      },
      homeTeam: {
        teamTricode: 'LAL',
        teamName: 'Lakers',
        score: 108,
        players: [],
      },
    },
  });
  assert.ok(parsed);
  assert.equal(parsed.awayTeam.score, 112);
  assert.equal(parsed.awayTeam.players[0].points, 31);
});

test('calculateBankrollStats computes W-L-P, ROI, profit, and bankroll curve', () => {
  const b1 = makeBet({
    id: 'b1',
    stake: 20,
    marketProb: 50,
    status: 'won',
    profit: computeSettledProfit('won', 20, 50),
    settledAt: '2026-12-13T23:00:00Z',
  });
  const b2 = makeBet({
    id: 'b2',
    stake: 10,
    marketProb: 50,
    status: 'lost',
    profit: computeSettledProfit('lost', 10, 50),
    settledAt: '2026-12-13T23:30:00Z',
  });
  const b3 = makeBet({ id: 'b3', stake: 15, status: 'pending' });

  const stats = calculateBankrollStats([b1, b2, b3], 1000);
  assert.equal(stats.wins, 1);
  assert.equal(stats.losses, 1);
  assert.equal(stats.pushes, 0);
  assert.equal(stats.pending, 1);
  assert.equal(stats.totalProfit, 10);
  assert.equal(stats.currentBankroll, 1010);
  assert.equal(stats.roiPct, 33.3);
  assert.equal(stats.curve.length, 3);
  assert.equal(stats.curve[2].bankroll, 1010);
});

test('parsePolymarketEventMarkets maps Yes/No player prop outcomes to Over/Under', () => {
  const markets = parsePolymarketEventMarkets({
    slug: 'nba-lac-sas-2026-12-13',
    markets: [
      {
        id: 'prop-1',
        question: 'Stephon Castle: Points O/U 22.5',
        outcomes: '["Yes", "No"]',
        outcomePrices: '["0.25", "0.75"]',
        sportsMarketType: 'points',
        line: 22.5,
      },
    ],
  });
  assert.equal(markets.length, 1);
  assert.equal(markets[0].outcomes[0].label, 'Over');
  assert.equal(markets[0].outcomes[1].label, 'Under');
});

test('parseEspnBoxscore and Polymarket underdog spread grading work end-to-end', () => {
  const box = parseEspnBoxscore({
    header: {
      id: '401910098',
      competitions: [
        {
          status: { type: { state: 'post', completed: true } },
          competitors: [
            { homeAway: 'away', score: '115', team: { abbreviation: 'BOS', name: 'Celtics', displayName: 'Boston Celtics' } },
            { homeAway: 'home', score: '105', team: { abbreviation: 'BKN', name: 'Nets', displayName: 'Brooklyn Nets' } },
          ],
        },
      ],
    },
    boxscore: {
      players: [
        {
          team: { abbreviation: 'BOS', displayName: 'Boston Celtics' },
          statistics: [
            {
              labels: ['MIN', 'PTS', 'FG', '3PT', 'FT', 'REB', 'AST'],
              athletes: [
                { didNotPlay: false, athlete: { displayName: 'Jayson Tatum' }, stats: ['38', '36', '10-24', '5-13', '11-13', '6', '11'] },
              ],
            },
          ],
        },
      ],
    },
  });
  assert.ok(box);
  assert.equal(box.gameStatus, 3);
  assert.equal(box.awayTeam.score, 115);
  assert.equal(box.awayTeam.players[0].points, 36);
  assert.equal(box.awayTeam.players[0].assists, 11);

  // Polymarket spread format: question has favorite (-6.5), user backed underdog Nets (+6.5) -> lost by 10 -> lost
  const spreadUnderdog = gradePaperBet(
    makeBet({
      marketType: 'spreads',
      marketQuestion: 'Spread: Celtics (-6.5)',
      betLabel: 'Nets +6.5',
      outcomeLabel: 'Nets',
      teamTricode: 'BKN',
      line: -6.5,
      awayTricode: 'BOS',
      homeTricode: 'BKN',
    }),
    box
  );
  assert.ok(spreadUnderdog);
  assert.equal(spreadUnderdog.status, 'lost');

  // Polymarket Yes/No player prop (Yes = Over 30.5 -> Tatum had 36 -> won)
  const propYes = gradePaperBet(
    makeBet({
      marketType: 'points',
      betLabel: 'Jayson Tatum Over 30.5 Points',
      outcomeLabel: 'Yes',
      playerName: 'Jayson Tatum',
      line: 30.5,
    }),
    box
  );
  assert.ok(propYes);
  assert.equal(propYes.status, 'won');
  assert.equal(propYes.settlementNote, 'Jayson Tatum: 36 pts, line 30.5');
});

test('calculateAvgBetProbFromDailyProfit derives single-bet probability from daily profit', () => {
  // Break-even ($0 profit on $100 stake at 50% avg market prob) => 50.0%
  const even = calculateAvgBetProbFromDailyProfit(0, 100, 50);
  assert.equal(even.avgBetProbPct, 50);
  assert.equal(even.edgeOverBreakEvenPct, 0);
  assert.equal(even.dailyRoiPct, 0);

  // +$20 profit on $100 stake at 50% avg market prob (+20% ROI) => 60.0%
  const winning = calculateAvgBetProbFromDailyProfit(20, 100, 50);
  assert.equal(winning.avgBetProbPct, 60);
  assert.equal(winning.edgeOverBreakEvenPct, 10);
  assert.equal(winning.dailyRoiPct, 20);

  // -$25 profit on $100 stake at 52% avg market prob (-25% ROI) => 39.0%
  const losing = calculateAvgBetProbFromDailyProfit(-25, 100, 52);
  assert.equal(losing.avgBetProbPct, 39);
  assert.equal(losing.edgeOverBreakEvenPct, -13);
  assert.equal(losing.dailyRoiPct, -25);

  // Clamps cleanly at [0, 100]
  assert.equal(calculateAvgBetProbFromDailyProfit(-150, 100, 50).avgBetProbPct, 0);
  assert.equal(calculateAvgBetProbFromDailyProfit(250, 100, 60).avgBetProbPct, 100);
});

test('calculateNightlyTotals groups by gameDate newest-first with stake total, profit, and avg bet prob', () => {
  const bets: PaperBet[] = [
    makeBet({
      id: 'n1-1',
      gameDate: '2026-12-12',
      stake: 20,
      marketProb: 50,
      aiProb: 58,
      status: 'won',
      profit: 20,
    }),
    makeBet({
      id: 'n1-2',
      gameDate: '2026-12-12',
      stake: 20,
      marketProb: 50,
      aiProb: 56,
      status: 'lost',
      profit: -20,
    }),
    makeBet({
      id: 'n2-1',
      gameDate: '2026-12-13',
      stake: 30,
      marketProb: 50,
      aiProb: 60,
      status: 'won',
      profit: 30,
    }),
    makeBet({
      id: 'n2-2',
      gameDate: '2026-12-13',
      stake: 20,
      marketProb: 50,
      aiProb: 55,
      status: 'pending',
      profit: null,
    }),
  ];

  const nightly = calculateNightlyTotals(bets);
  assert.equal(nightly.length, 2);

  // Most recent night first (2026-12-13)
  assert.equal(nightly[0].date, '2026-12-13');
  assert.equal(nightly[0].betCount, 2);
  assert.equal(nightly[0].totalStake, 50);
  assert.equal(nightly[0].settledStake, 30);
  assert.equal(nightly[0].totalProfit, 30);
  assert.equal(nightly[0].roiPct, 100);
  assert.equal(nightly[0].wins, 1);
  assert.equal(nightly[0].pending, 1);
  assert.equal(nightly[0].avgBetProbFromProfit, 100);

  // Prior night (2026-12-12): $40 staked, $0 profit => 50% avg bet prob
  assert.equal(nightly[1].date, '2026-12-12');
  assert.equal(nightly[1].totalStake, 40);
  assert.equal(nightly[1].totalProfit, 0);
  assert.equal(nightly[1].avgBetProbFromProfit, 50);
});

test('calculateSlipTotals sums stake, EV, max potential profit, and average probabilities', () => {
  const totals = calculateSlipTotals([
    { stake: 20, marketProb: 50, aiProb: 58, expectedValueDollars: 3.2 },
    { stake: 10, marketProb: 40, aiProb: 48, expectedValueDollars: 2.0 },
  ]);

  assert.equal(totals.totalStake, 30);
  assert.equal(totals.totalExpectedValue, 5.2);
  assert.equal(totals.maxPotentialProfit, 35); // $20 + $15
  assert.equal(totals.avgMarketProb, 45);
  assert.equal(totals.avgAiProb, 53);
});


