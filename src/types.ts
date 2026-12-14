export type SportsMarketType =
  | 'moneyline'
  | 'spreads'
  | 'totals'
  | 'points'
  | 'rebounds'
  | 'assists';

export type BetTypeFilter = 'all' | SportsMarketType;

export type StakeRange = '$1-10' | '$10-20' | '$20-30' | '$30-40' | '$40-50';

export type RiskLevel = 'low' | 'medium' | 'high';

export type ConfidenceLevel = 'low' | 'medium' | 'high';

export type BetStatus = 'pending' | 'won' | 'lost' | 'push';

export interface DataSourceStatus {
  id: 'nba' | 'polymarket' | 'espn';
  name: string;
  ok: boolean;
  updatedAt: string | null;
  error: string | null;
  details?: string;
}

export interface InjuryItem {
  playerName: string;
  teamTricode: string;
  teamName: string;
  position: string;
  status: string;
  detail: string;
}

export interface MarketOutcome {
  label: string;
  prob: number; // 0 to 1
  americanOdds: string;
}

export interface NormalizedMarket {
  id: string;
  eventSlug?: string;
  question: string;
  groupItemTitle?: string;
  marketType: SportsMarketType;
  line: number | null;
  playerName: string | null;
  outcomes: MarketOutcome[];
}

export interface TeamInfo {
  teamId: number;
  tricode: string;
  name: string;
  city: string;
  wins: number;
  losses: number;
  score: number;
}

export interface LiveGame {
  gameId: string;
  gameDate: string; // YYYY-MM-DD in US Eastern
  gameStatus: 1 | 2 | 3; // 1=scheduled, 2=live, 3=final
  gameStatusText: string;
  gameTimeUTC: string;
  awayTeam: TeamInfo;
  homeTeam: TeamInfo;
  injuries: InjuryItem[];
  markets: NormalizedMarket[];
  polymarketSlug: string | null;
}

export interface SlateResponse {
  fetchedAt: string;
  gameDate: string;
  sources: DataSourceStatus[];
  games: LiveGame[];
}

export interface GroundingCitation {
  title: string;
  uri: string;
}

export interface AIPick {
  id: string;
  rank: number;
  betLabel: string;
  game: string;
  gameId: string;
  gameDate: string;
  awayTricode: string;
  homeTricode: string;
  marketId: string;
  marketQuestion: string;
  marketType: SportsMarketType;
  outcomeLabel: string;
  line: number | null;
  playerName: string | null;
  teamTricode: string | null;
  marketProb: number; // 0-100
  marketOdds: string;
  aiProb: number; // 0-100
  edgePoints: number;
  expectedValuePct: number;
  expectedValueDollars: number;
  confidence: ConfidenceLevel;
  stake: number;
  takeAtOdds: string;
  pros: string[];
  cons: string[];
  newsNote?: string;
}

export interface PicksResponse {
  generatedAt: string;
  picks: AIPick[];
  citations: GroundingCitation[];
  aiInput: unknown;
  warning?: string;
}

export interface PaperBet extends AIPick {
  createdAt: string;
  status: BetStatus;
  settledAt: string | null;
  settlementNote: string | null;
  profit: number | null;
  batchId: string;
}

export interface GradeUpdate {
  betId: string;
  status: BetStatus;
  settlementNote: string;
  profit: number;
  settledAt: string;
}

export interface GradeResponse {
  checkedAt: string;
  updates: GradeUpdate[];
  errors: string[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: GroundingCitation[];
  createdAt: string;
}
