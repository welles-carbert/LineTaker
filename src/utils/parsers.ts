import type {
  InjuryItem,
  NormalizedMarket,
  SportsMarketType,
  TeamInfo,
} from '../types.ts';
import { probToAmericanOdds } from './bettingMath.ts';

export const ALLOWED_MARKET_TYPES = new Set<SportsMarketType>([
  'moneyline',
  'spreads',
  'totals',
  'points',
  'rebounds',
  'assists',
]);

// Canonical NBA team lookup table for matching ESPN names & Polymarket event titles/slugs
export const NBA_TEAMS: Record<
  string,
  { city: string; name: string; aliases: string[] }
> = {
  ATL: { city: 'Atlanta', name: 'Hawks', aliases: ['atl', 'atlanta', 'hawks'] },
  BOS: { city: 'Boston', name: 'Celtics', aliases: ['bos', 'boston', 'celtics'] },
  BKN: { city: 'Brooklyn', name: 'Nets', aliases: ['bkn', 'brk', 'brooklyn', 'nets'] },
  CHA: { city: 'Charlotte', name: 'Hornets', aliases: ['cha', 'cho', 'charlotte', 'hornets'] },
  CHI: { city: 'Chicago', name: 'Bulls', aliases: ['chi', 'chicago', 'bulls'] },
  CLE: { city: 'Cleveland', name: 'Cavaliers', aliases: ['cle', 'cleveland', 'cavaliers', 'cavs'] },
  DAL: { city: 'Dallas', name: 'Mavericks', aliases: ['dal', 'dallas', 'mavericks', 'mavs'] },
  DEN: { city: 'Denver', name: 'Nuggets', aliases: ['den', 'denver', 'nuggets'] },
  DET: { city: 'Detroit', name: 'Pistons', aliases: ['det', 'detroit', 'pistons'] },
  GSW: { city: 'Golden State', name: 'Warriors', aliases: ['gsw', 'gs', 'golden state', 'warriors'] },
  HOU: { city: 'Houston', name: 'Rockets', aliases: ['hou', 'houston', 'rockets'] },
  IND: { city: 'Indiana', name: 'Pacers', aliases: ['ind', 'indiana', 'pacers'] },
  LAC: { city: 'LA', name: 'Clippers', aliases: ['lac', 'clippers', 'la clippers', 'los angeles clippers'] },
  LAL: { city: 'Los Angeles', name: 'Lakers', aliases: ['lal', 'lakers', 'la lakers', 'los angeles lakers'] },
  MEM: { city: 'Memphis', name: 'Grizzlies', aliases: ['mem', 'memphis', 'grizzlies'] },
  MIA: { city: 'Miami', name: 'Heat', aliases: ['mia', 'miami', 'heat'] },
  MIL: { city: 'Milwaukee', name: 'Bucks', aliases: ['mil', 'milwaukee', 'bucks'] },
  MIN: { city: 'Minnesota', name: 'Timberwolves', aliases: ['min', 'minnesota', 'timberwolves', 'wolves'] },
  NOP: { city: 'New Orleans', name: 'Pelicans', aliases: ['nop', 'no', 'new orleans', 'pelicans'] },
  NYK: { city: 'New York', name: 'Knicks', aliases: ['nyk', 'ny', 'new york', 'knicks'] },
  OKC: { city: 'Oklahoma City', name: 'Thunder', aliases: ['okc', 'oklahoma city', 'thunder'] },
  ORL: { city: 'Orlando', name: 'Magic', aliases: ['orl', 'orlando', 'magic'] },
  PHI: { city: 'Philadelphia', name: '76ers', aliases: ['phi', 'philadelphia', '76ers', 'sixers'] },
  PHX: { city: 'Phoenix', name: 'Suns', aliases: ['phx', 'pho', 'phoenix', 'suns'] },
  POR: { city: 'Portland', name: 'Trail Blazers', aliases: ['por', 'portland', 'trail blazers', 'blazers'] },
  SAC: { city: 'Sacramento', name: 'Kings', aliases: ['sac', 'sacramento', 'kings'] },
  SAS: { city: 'San Antonio', name: 'Spurs', aliases: ['sas', 'sa', 'san antonio', 'spurs'] },
  TOR: { city: 'Toronto', name: 'Raptors', aliases: ['tor', 'toronto', 'raptors'] },
  UTA: { city: 'Utah', name: 'Jazz', aliases: ['uta', 'utah', 'jazz'] },
  WAS: { city: 'Washington', name: 'Wizards', aliases: ['was', 'wsh', 'washington', 'wizards'] },
};

export function normalizeText(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function resolveTeamTricode(teamNameOrCode: string): string | null {
  const norm = normalizeText(teamNameOrCode);
  if (!norm) return null;

  const upper = teamNameOrCode.trim().toUpperCase();
  if (NBA_TEAMS[upper]) return upper;

  for (const [tricode, info] of Object.entries(NBA_TEAMS)) {
    const fullName = normalizeText(`${info.city} ${info.name}`);
    if (norm === fullName || norm === normalizeText(info.name)) {
      return tricode;
    }
    if (info.aliases.some((a) => norm === a || norm.includes(info.name.toLowerCase()))) {
      // Avoid matching "la" to wrong Los Angeles team
      if ((tricode === 'LAC' || tricode === 'LAL') && !norm.includes(info.name.toLowerCase())) {
        continue;
      }
      return tricode;
    }
  }
  return null;
}

export function normalizeSportsMarketType(raw?: string | null): SportsMarketType | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  if (ALLOWED_MARKET_TYPES.has(cleaned as SportsMarketType)) {
    return cleaned as SportsMarketType;
  }
  return null;
}

export function parseJsonStringArray(input: unknown): string[] {
  if (Array.isArray(input)) {
    return input.map((v) => String(v));
  }
  if (typeof input === 'string') {
    try {
      const parsed = JSON.parse(input);
      if (Array.isArray(parsed)) {
        return parsed.map((v) => String(v));
      }
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Extracts a numeric betting line from Polymarket's `line` field or question text.
 */
export function extractLine(
  rawLine: unknown,
  question: string,
  marketType: SportsMarketType
): number | null {
  if (rawLine !== undefined && rawLine !== null && rawLine !== '') {
    const num = Number(rawLine);
    if (Number.isFinite(num)) return num;
  }
  if (marketType === 'moneyline') return null;

  // Match signed spread like (-4.5) or +3.5
  if (marketType === 'spreads') {
    const spreadMatch = question.match(/([+-]\d+(?:\.\d+)?)/);
    if (spreadMatch) {
      const parsed = Number(spreadMatch[1]);
      if (Number.isFinite(parsed)) return parsed;
    }
  }

  // Match O/U 228.5 or Over/Under 25.5 or "25.5+"
  const ouMatch = question.match(/(?:o\/u|over\/under|over|under|total)\s*[:\s]*(\d+(?:\.\d+)?)/i);
  if (ouMatch) {
    const parsed = Number(ouMatch[1]);
    if (Number.isFinite(parsed)) return parsed;
  }

  const decimalMatch = question.match(/(\d+\.\d+)/);
  if (decimalMatch) {
    const parsed = Number(decimalMatch[1]);
    if (Number.isFinite(parsed)) return parsed;
  }

  return null;
}

/**
 * Extracts player name from player-prop question strings like
 * "LeBron James: Points O/U 25.5" or "Jayson Tatum Points Over/Under 27.5"
 */
export function extractPlayerName(
  question: string,
  marketType: SportsMarketType
): string | null {
  if (marketType !== 'points' && marketType !== 'rebounds' && marketType !== 'assists') {
    return null;
  }
  const colonIdx = question.indexOf(':');
  if (colonIdx > 2) {
    const candidate = question.slice(0, colonIdx).trim();
    if (candidate.split(/\s+/).length >= 2 && !/^(over|under|total|spread)/i.test(candidate)) {
      return candidate;
    }
  }
  const statRegex = new RegExp(
    `^(.+?)\\s+(?:${marketType}|pts|reb|ast|o\\/u|over|under)`,
    'i'
  );
  const match = question.match(statRegex);
  if (match && match[1]) {
    const candidate = match[1].replace(/[-–:|]+$/, '').trim();
    if (candidate.split(/\s+/).length >= 2) {
      return candidate;
    }
  }
  return null;
}

export interface RawPolymarketMarket {
  id?: string | number;
  question?: string;
  groupItemTitle?: string;
  outcomes?: string | string[];
  outcomePrices?: string | string[];
  sportsMarketType?: string;
  line?: number | string | null;
  closed?: boolean;
  active?: boolean;
}

export interface RawPolymarketEvent {
  id?: string | number;
  slug?: string;
  title?: string;
  markets?: RawPolymarketMarket[];
}

export function parsePolymarketEventMarkets(event: RawPolymarketEvent): NormalizedMarket[] {
  const rawMarkets = Array.isArray(event.markets) ? event.markets : [];
  const results: NormalizedMarket[] = [];

  for (const m of rawMarkets) {
    if (m.closed === true || m.active === false) continue;

    const marketType = normalizeSportsMarketType(m.sportsMarketType);
    if (!marketType) continue;

    const outcomes = parseJsonStringArray(m.outcomes);
    const prices = parseJsonStringArray(m.outcomePrices).map(Number);

    if (outcomes.length < 2 || outcomes.length !== prices.length) continue;
    if (prices.some((p) => !Number.isFinite(p) || p <= 0.005 || p >= 0.995)) continue;

    const question = String(m.question ?? m.groupItemTitle ?? '').trim();
    const line = extractLine(m.line, question, marketType);
    const playerName = extractPlayerName(question, marketType);

    results.push({
      id: String(m.id ?? `${event.slug ?? 'pm'}-${results.length}`),
      eventSlug: event.slug,
      question,
      groupItemTitle: m.groupItemTitle,
      marketType,
      line,
      playerName,
      outcomes: outcomes.map((rawLabel, i) => {
        let label = rawLabel;
        if (
          (marketType === 'points' || marketType === 'rebounds' || marketType === 'assists') &&
          (rawLabel.toLowerCase() === 'yes' || rawLabel.toLowerCase() === 'no')
        ) {
          label = rawLabel.toLowerCase() === 'yes' ? 'Over' : 'Under';
        }
        return {
          label,
          prob: Number(prices[i].toFixed(4)),
          americanOdds: probToAmericanOdds(prices[i]),
        };
      }),
    });
  }

  return results;
}

/**
 * Matches a Polymarket event to an NBA game by team names / tricodes (and date when present).
 */
export function doesPolymarketEventMatchGame(
  event: RawPolymarketEvent,
  away: TeamInfo,
  home: TeamInfo,
  gameDate: string
): boolean {
  const slug = (event.slug ?? '').toLowerCase();
  const title = normalizeText(event.title ?? '');
  const expectedSlug = `nba-${away.tricode.toLowerCase()}-${home.tricode.toLowerCase()}-${gameDate}`;
  if (slug === expectedSlug) return true;

  // If event slug has a different date embedded (YYYY-MM-DD), skip mismatched date
  const slugDateMatch = slug.match(/(\d{4}-\d{2}-\d{2})/);
  if (slugDateMatch && slugDateMatch[1] !== gameDate) {
    return false;
  }

  const awayInfo = NBA_TEAMS[away.tricode];
  const homeInfo = NBA_TEAMS[home.tricode];

  const awayMatches =
    title.includes(normalizeText(away.name)) ||
    (awayInfo ? awayInfo.aliases.some((a) => a.length > 3 && title.includes(a)) : false);
  const homeMatches =
    title.includes(normalizeText(home.name)) ||
    (homeInfo ? homeInfo.aliases.some((a) => a.length > 3 && title.includes(a)) : false);

  return awayMatches && homeMatches;
}

/**
 * Formats a UTC ISO timestamp to a US Eastern date string (YYYY-MM-DD).
 */
export function toEasternDateString(isoDate: string | Date): string {
  const d = typeof isoDate === 'string' ? new Date(isoDate) : isoDate;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Parses ESPN's NBA injuries JSON into a map keyed by NBA team tricode.
 */
export function parseEspnInjuries(payload: unknown): Record<string, InjuryItem[]> {
  const byTeam: Record<string, InjuryItem[]> = {};
  const root = payload as {
    injuries?: Array<{
      displayName?: string;
      injuries?: Array<{
        status?: string;
        shortComment?: string;
        longComment?: string;
        athlete?: {
          displayName?: string;
          position?: { abbreviation?: string };
        };
        details?: {
          type?: string;
          detail?: string;
          side?: string;
        };
      }>;
    }>;
  };

  if (!root || !Array.isArray(root.injuries)) return byTeam;

  for (const teamGroup of root.injuries) {
    const teamName = teamGroup.displayName ?? '';
    const tricode = resolveTeamTricode(teamName);
    if (!tricode) continue;

    const items: InjuryItem[] = [];
    for (const inj of teamGroup.injuries ?? []) {
      const playerName = inj.athlete?.displayName?.trim();
      if (!playerName) continue;
      const status = (inj.status ?? 'Questionable').trim();
      const detailParts = [inj.details?.type, inj.details?.detail].filter(Boolean);
      const detail =
        detailParts.length > 0
          ? detailParts.join(' - ')
          : (inj.shortComment ?? '').slice(0, 80);

      items.push({
        playerName,
        teamTricode: tricode,
        teamName,
        position: inj.athlete?.position?.abbreviation ?? '',
        status,
        detail,
      });
    }

    if (items.length > 0) {
      byTeam[tricode] = items;
    }
  }

  return byTeam;
}
