import type {
  DataSourceStatus,
  InjuryItem,
  LiveGame,
  NormalizedMarket,
  SlateResponse,
} from '../src/types.ts';
import {
  doesPolymarketEventMatchGame,
  parseEspnInjuries,
  parsePolymarketEventMarkets,
  resolveTeamTricode,
  toEasternDateString,
  type RawPolymarketEvent,
} from '../src/utils/parsers.ts';
import {
  parseEspnBoxscore,
  parseNbaBoxscore,
  type BoxscoreGame,
} from '../src/utils/grading.ts';

const NBA_SCOREBOARD_URL =
  'https://cdn.nba.com/static/json/liveData/scoreboard/todaysScoreboard_00.json';
const ESPN_SCOREBOARD_URL =
  'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard';
const ESPN_INJURIES_URL =
  'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries';
const POLYMARKET_BASE = 'https://gamma-api.polymarket.com/events';

const DEFAULT_HEADERS: Record<string, string> = {
  Accept: 'application/json',
  'Accept-Encoding': 'gzip, deflate, br',
  'User-Agent':
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

const NBA_HEADERS: Record<string, string> = {
  ...DEFAULT_HEADERS,
  Referer: 'https://www.nba.com/',
  Origin: 'https://www.nba.com',
};

async function fetchJsonWithTimeout(
  url: string,
  headers: Record<string, string> = DEFAULT_HEADERS,
  timeoutMs = 12000
): Promise<unknown> {
  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
  }
  return response.json();
}

interface RawNbaScoreboard {
  scoreboard?: {
    gameDate?: string;
    games?: Array<{
      gameId?: string;
      gameStatus?: number;
      gameStatusText?: string;
      gameTimeUTC?: string;
      homeTeam?: {
        teamId?: number;
        teamTricode?: string;
        teamName?: string;
        teamCity?: string;
        wins?: number;
        losses?: number;
        score?: number;
      };
      awayTeam?: {
        teamId?: number;
        teamTricode?: string;
        teamName?: string;
        teamCity?: string;
        wins?: number;
        losses?: number;
        score?: number;
      };
    }>;
  };
}

interface RawEspnScoreboard {
  day?: { date?: string };
  events?: Array<{
    id?: string;
    date?: string;
    status?: {
      type?: {
        state?: string; // 'pre' | 'in' | 'post'
        shortDetail?: string;
        completed?: boolean;
      };
    };
    competitions?: Array<{
      competitors?: Array<{
        homeAway?: string;
        score?: string | number;
        records?: Array<{ type?: string; summary?: string }>;
        team?: {
          id?: string | number;
          abbreviation?: string;
          location?: string;
          name?: string;
          displayName?: string;
        };
      }>;
    }>;
  }>;
}

function parseRecordSummary(summary?: string): { wins: number; losses: number } {
  if (!summary) return { wins: 0, losses: 0 };
  const [w, l] = summary.split('-').map(Number);
  return {
    wins: Number.isFinite(w) ? w : 0,
    losses: Number.isFinite(l) ? l : 0,
  };
}

function parseEspnScoreboardGames(raw: RawEspnScoreboard): {
  gameDate: string;
  games: LiveGame[];
} {
  const gameDate = raw.day?.date || toEasternDateString(new Date());
  const games: LiveGame[] = [];

  for (const ev of raw.events ?? []) {
    const comp = ev.competitions?.[0];
    if (!ev.id || !comp?.competitors) continue;
    const awayComp = comp.competitors.find((c) => c.homeAway === 'away');
    const homeComp = comp.competitors.find((c) => c.homeAway === 'home');
    if (!awayComp?.team || !homeComp?.team) continue;

    const awayTri =
      resolveTeamTricode(awayComp.team.displayName || awayComp.team.abbreviation || '') ||
      String(awayComp.team.abbreviation ?? '');
    const homeTri =
      resolveTeamTricode(homeComp.team.displayName || homeComp.team.abbreviation || '') ||
      String(homeComp.team.abbreviation ?? '');

    const awayRec = parseRecordSummary(
      awayComp.records?.find((r) => r.type === 'total')?.summary ??
        awayComp.records?.[0]?.summary
    );
    const homeRec = parseRecordSummary(
      homeComp.records?.find((r) => r.type === 'total')?.summary ??
        homeComp.records?.[0]?.summary
    );

    const state = ev.status?.type?.state;
    const gameStatus = (
      state === 'post' || ev.status?.type?.completed ? 3 : state === 'in' ? 2 : 1
    ) as 1 | 2 | 3;

    const shortDetail = ev.status?.type?.shortDetail?.trim() || 'Scheduled';
    const gDate = ev.date ? toEasternDateString(ev.date) : gameDate;

    games.push({
      gameId: `espn_${ev.id}`,
      gameDate: gDate,
      gameStatus,
      gameStatusText: shortDetail.replace(/^\d+\/\d+\s*-\s*/, ''),
      gameTimeUTC: ev.date ?? '',
      awayTeam: {
        teamId: Number(awayComp.team.id ?? 0),
        tricode: awayTri,
        name: String(awayComp.team.name ?? awayTri),
        city: String(awayComp.team.location ?? ''),
        wins: awayRec.wins,
        losses: awayRec.losses,
        score: Number(awayComp.score ?? 0),
      },
      homeTeam: {
        teamId: Number(homeComp.team.id ?? 0),
        tricode: homeTri,
        name: String(homeComp.team.name ?? homeTri),
        city: String(homeComp.team.location ?? ''),
        wins: homeRec.wins,
        losses: homeRec.losses,
        score: Number(homeComp.score ?? 0),
      },
      injuries: [],
      markets: [],
      polymarketSlug: null,
    });
  }

  return { gameDate, games };
}

let cachedSlate: { data: SlateResponse; expiresAt: number } | null = null;

export function getCachedSlate(): SlateResponse | null {
  if (cachedSlate && Date.now() < cachedSlate.expiresAt) {
    return cachedSlate.data;
  }
  return null;
}

export async function fetchLiveSlate(forceRefresh = false): Promise<SlateResponse> {
  if (!forceRefresh && cachedSlate && Date.now() < cachedSlate.expiresAt) {
    return cachedSlate.data;
  }

  const fetchedAt = new Date().toISOString();
  const sources: DataSourceStatus[] = [];

  // 1. Fetch NBA Scoreboard (primary: cdn.nba.com, fallback to live ESPN NBA Scoreboard if cdn.nba.com blocks datacenter IP with 403)
  const [nbaResult, espnInjResult] = await Promise.allSettled([
    fetchJsonWithTimeout(NBA_SCOREBOARD_URL, NBA_HEADERS, 8000),
    fetchJsonWithTimeout(ESPN_INJURIES_URL, DEFAULT_HEADERS, 12000),
  ]);

  let gameDate = toEasternDateString(new Date());
  const games: LiveGame[] = [];

  if (nbaResult.status === 'fulfilled') {
    const raw = nbaResult.value as RawNbaScoreboard;
    const sb = raw?.scoreboard;
    if (sb?.gameDate) {
      gameDate = sb.gameDate;
    }
    const rawGames = Array.isArray(sb?.games) ? sb.games : [];

    for (const g of rawGames) {
      if (!g.gameId || !g.homeTeam?.teamTricode || !g.awayTeam?.teamTricode) continue;
      const gDate = sb?.gameDate || (g.gameTimeUTC ? toEasternDateString(g.gameTimeUTC) : gameDate);
      const status = (g.gameStatus === 2 ? 2 : g.gameStatus === 3 ? 3 : 1) as 1 | 2 | 3;

      games.push({
        gameId: String(g.gameId),
        gameDate: gDate,
        gameStatus: status,
        gameStatusText: String(g.gameStatusText ?? 'Scheduled').trim(),
        gameTimeUTC: String(g.gameTimeUTC ?? ''),
        awayTeam: {
          teamId: Number(g.awayTeam.teamId ?? 0),
          tricode: String(g.awayTeam.teamTricode),
          name: String(g.awayTeam.teamName ?? g.awayTeam.teamTricode),
          city: String(g.awayTeam.teamCity ?? ''),
          wins: Number(g.awayTeam.wins ?? 0),
          losses: Number(g.awayTeam.losses ?? 0),
          score: Number(g.awayTeam.score ?? 0),
        },
        homeTeam: {
          teamId: Number(g.homeTeam.teamId ?? 0),
          tricode: String(g.homeTeam.teamTricode),
          name: String(g.homeTeam.teamName ?? g.homeTeam.teamTricode),
          city: String(g.homeTeam.teamCity ?? ''),
          wins: Number(g.homeTeam.wins ?? 0),
          losses: Number(g.homeTeam.losses ?? 0),
          score: Number(g.homeTeam.score ?? 0),
        },
        injuries: [],
        markets: [],
        polymarketSlug: null,
      });
    }

    sources.push({
      id: 'nba',
      name: 'NBA Scoreboard',
      ok: true,
      updatedAt: fetchedAt,
      error: null,
      details: `${games.length} game${games.length === 1 ? '' : 's'} on ${gameDate}`,
    });
  } else {
    // cdn.nba.com blocked or unavailable — try ESPN live NBA scoreboard (real live data only)
    try {
      const espnSb = (await fetchJsonWithTimeout(
        ESPN_SCOREBOARD_URL,
        DEFAULT_HEADERS,
        10000
      )) as RawEspnScoreboard;
      const parsed = parseEspnScoreboardGames(espnSb);
      gameDate = parsed.gameDate;
      games.push(...parsed.games);
      sources.push({
        id: 'nba',
        name: 'NBA Scoreboard',
        ok: true,
        updatedAt: fetchedAt,
        error: null,
        details: `${games.length} live game${games.length === 1 ? '' : 's'} (ESPN mirror)`,
      });
    } catch {
      sources.push({
        id: 'nba',
        name: 'NBA Scoreboard',
        ok: false,
        updatedAt: null,
        error:
          nbaResult.reason instanceof Error
            ? nbaResult.reason.message
            : 'Failed to fetch NBA scoreboard',
      });
    }
  }

  // 2. Attach ESPN Injuries
  let injuriesByTeam: Record<string, InjuryItem[]> = {};
  if (espnInjResult.status === 'fulfilled') {
    injuriesByTeam = parseEspnInjuries(espnInjResult.value);
    const totalInjuries = Object.values(injuriesByTeam).reduce((acc, arr) => acc + arr.length, 0);
    sources.push({
      id: 'espn',
      name: 'ESPN Injuries',
      ok: true,
      updatedAt: fetchedAt,
      error: null,
      details: `${totalInjuries} league report${totalInjuries === 1 ? '' : 's'}`,
    });
  } else {
    sources.push({
      id: 'espn',
      name: 'ESPN Injuries',
      ok: false,
      updatedAt: null,
      error:
        espnInjResult.reason instanceof Error
          ? espnInjResult.reason.message
          : 'Failed to fetch ESPN injuries',
    });
  }

  for (const game of games) {
    const awayInj = injuriesByTeam[game.awayTeam.tricode] ?? [];
    const homeInj = injuriesByTeam[game.homeTeam.tricode] ?? [];
    game.injuries = [...awayInj, ...homeInj];
  }

  // 3. Fetch Polymarket Gamma API odds
  let polymarketError: string | null = null;
  let polymarketAnySuccess = false;
  let totalMarketsFound = 0;

  if (games.length > 0) {
    const slugLookups = await Promise.allSettled(
      games.map(async (game) => {
        const slug = `nba-${game.awayTeam.tricode.toLowerCase()}-${game.homeTeam.tricode.toLowerCase()}-${game.gameDate}`;
        const url = `${POLYMARKET_BASE}?slug=${encodeURIComponent(slug)}`;
        const data = await fetchJsonWithTimeout(url, DEFAULT_HEADERS, 10000);
        const events = Array.isArray(data) ? (data as RawPolymarketEvent[]) : [];
        return { gameId: game.gameId, slug, event: events[0] ?? null };
      })
    );

    const unmatchedGames: LiveGame[] = [];

    slugLookups.forEach((res, idx) => {
      const game = games[idx];
      if (res.status === 'fulfilled') {
        polymarketAnySuccess = true;
        const ev = res.value.event;
        if (ev) {
          const parsed = parsePolymarketEventMarkets(ev);
          if (parsed.length > 0) {
            game.markets = parsed;
            game.polymarketSlug = ev.slug ?? res.value.slug;
            totalMarketsFound += parsed.length;
            return;
          }
        }
        unmatchedGames.push(game);
      } else {
        if (!polymarketError) {
          polymarketError =
            res.reason instanceof Error ? res.reason.message : 'Polymarket request failed';
        }
        unmatchedGames.push(game);
      }
    });

    // Fallback search for any games not matched by direct slug
    if (unmatchedGames.length > 0) {
      try {
        const fallbackUrl = `${POLYMARKET_BASE}?tag_slug=nba&closed=false&limit=100`;
        let fallbackRaw = await fetchJsonWithTimeout(fallbackUrl, DEFAULT_HEADERS, 12000);
        if (!Array.isArray(fallbackRaw)) {
          // Retry with limit=50 in case upstream rejects uncompressed >50
          fallbackRaw = await fetchJsonWithTimeout(
            `${POLYMARKET_BASE}?tag_slug=nba&closed=false&limit=50`,
            DEFAULT_HEADERS,
            12000
          );
        }
        polymarketAnySuccess = true;
        polymarketError = null;
        const allEvents = Array.isArray(fallbackRaw)
          ? (fallbackRaw as RawPolymarketEvent[])
          : [];

        for (const game of unmatchedGames) {
          const matchingEvents = allEvents.filter((ev) =>
            doesPolymarketEventMatchGame(ev, game.awayTeam, game.homeTeam, game.gameDate)
          );
          if (matchingEvents.length > 0) {
            const combined: NormalizedMarket[] = [];
            const seenIds = new Set<string>();
            for (const ev of matchingEvents) {
              for (const m of parsePolymarketEventMarkets(ev)) {
                if (!seenIds.has(m.id)) {
                  seenIds.add(m.id);
                  combined.push(m);
                }
              }
            }
            if (combined.length > 0) {
              game.markets = combined;
              game.polymarketSlug = matchingEvents[0].slug ?? null;
              totalMarketsFound += combined.length;
            }
          }
        }
      } catch (err) {
        if (!polymarketAnySuccess) {
          polymarketError =
            err instanceof Error ? err.message : 'Failed to fetch Polymarket NBA markets';
        }
      }
    }

    sources.push({
      id: 'polymarket',
      name: 'Polymarket Odds',
      ok: polymarketAnySuccess,
      updatedAt: polymarketAnySuccess ? fetchedAt : null,
      error: polymarketAnySuccess
        ? null
        : polymarketError ?? 'Unable to reach Polymarket Gamma API',
      details: polymarketAnySuccess
        ? `${totalMarketsFound} active market${totalMarketsFound === 1 ? '' : 's'}`
        : undefined,
    });
  } else {
    try {
      await fetchJsonWithTimeout(
        `${POLYMARKET_BASE}?tag_slug=nba&closed=false&limit=5`,
        DEFAULT_HEADERS,
        10000
      );
      sources.push({
        id: 'polymarket',
        name: 'Polymarket Odds',
        ok: true,
        updatedAt: fetchedAt,
        error: null,
        details: '0 games on today’s slate',
      });
    } catch (err) {
      sources.push({
        id: 'polymarket',
        name: 'Polymarket Odds',
        ok: false,
        updatedAt: null,
        error: err instanceof Error ? err.message : 'Failed to reach Polymarket',
      });
    }
  }

  const slate: SlateResponse = {
    fetchedAt,
    gameDate,
    sources,
    games,
  };

  cachedSlate = {
    data: slate,
    expiresAt: Date.now() + 60_000,
  };

  return slate;
}

const VALID_NBA_GAME_ID = /^\d{8,12}$/;
const VALID_ESPN_GAME_ID = /^espn_(\d{6,12})$/;

export async function fetchNbaBoxscore(gameId: string): Promise<BoxscoreGame | null> {
  const espnMatch = gameId.match(VALID_ESPN_GAME_ID);
  if (espnMatch) {
    const eventId = espnMatch[1];
    const url = `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${encodeURIComponent(eventId)}`;
    const raw = await fetchJsonWithTimeout(url, DEFAULT_HEADERS, 12000);
    return parseEspnBoxscore(raw, gameId);
  }

  if (!VALID_NBA_GAME_ID.test(gameId)) {
    throw new Error(`Invalid NBA gameId format: ${gameId}`);
  }
  const url = `https://cdn.nba.com/static/json/liveData/boxscore/boxscore_${gameId}.json`;
  const raw = await fetchJsonWithTimeout(url, NBA_HEADERS, 12000);
  return parseNbaBoxscore(raw);
}
