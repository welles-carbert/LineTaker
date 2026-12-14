import type { BetStatus, PaperBet } from '../types.ts';
import { computeSettledProfit } from './bettingMath.ts';
import { normalizeText, resolveTeamTricode } from './parsers.ts';

export interface BoxscorePlayer {
  name: string;
  points: number;
  rebounds: number;
  assists: number;
  played: boolean;
}

export interface BoxscoreGame {
  gameId: string;
  gameStatus: number; // 3 = final
  homeTeam: {
    tricode: string;
    name: string;
    score: number;
    players: BoxscorePlayer[];
  };
  awayTeam: {
    tricode: string;
    name: string;
    score: number;
    players: BoxscorePlayer[];
  };
}

export interface GradeResult {
  status: BetStatus;
  settlementNote: string;
  profit: number;
}

function parseMinutesPlayed(minutesStr: unknown): boolean {
  if (typeof minutesStr !== 'string' || !minutesStr.trim()) return false;
  // Format like "PT35M12.00S" or "35:12"
  const isoMatch = minutesStr.match(/PT(\d+)M(\d+(?:\.\d+)?)S/i);
  if (isoMatch) {
    return Number(isoMatch[1]) > 0 || Number(isoMatch[2]) > 0;
  }
  const colonMatch = minutesStr.match(/(\d+):(\d+)/);
  if (colonMatch) {
    return Number(colonMatch[1]) > 0 || Number(colonMatch[2]) > 0;
  }
  return false;
}

export function parseNbaBoxscore(raw: unknown): BoxscoreGame | null {
  const root = raw as {
    game?: {
      gameId?: string;
      gameStatus?: number;
      homeTeam?: {
        teamTricode?: string;
        teamName?: string;
        score?: number;
        players?: Array<{
          name?: string;
          firstName?: string;
          familyName?: string;
          played?: string;
          statistics?: {
            points?: number;
            reboundsTotal?: number;
            assists?: number;
            minutes?: string;
            minutesCalculated?: string;
          };
        }>;
      };
      awayTeam?: {
        teamTricode?: string;
        teamName?: string;
        score?: number;
        players?: Array<{
          name?: string;
          firstName?: string;
          familyName?: string;
          played?: string;
          statistics?: {
            points?: number;
            reboundsTotal?: number;
            assists?: number;
            minutes?: string;
            minutesCalculated?: string;
          };
        }>;
      };
    };
  };

  const g = root?.game;
  if (!g || !g.homeTeam || !g.awayTeam) return null;

  const mapPlayers = (
    players: NonNullable<typeof g.homeTeam>['players']
  ): BoxscorePlayer[] =>
    (players ?? []).map((p) => {
      const fullName =
        p.name || [p.firstName, p.familyName].filter(Boolean).join(' ').trim();
      const stats = p.statistics ?? {};
      const mins = stats.minutes ?? stats.minutesCalculated ?? '';
      const played =
        p.played === '1' ||
        parseMinutesPlayed(mins) ||
        (stats.points ?? 0) > 0 ||
        (stats.reboundsTotal ?? 0) > 0 ||
        (stats.assists ?? 0) > 0;
      return {
        name: fullName,
        points: Number(stats.points ?? 0),
        rebounds: Number(stats.reboundsTotal ?? 0),
        assists: Number(stats.assists ?? 0),
        played,
      };
    });

  return {
    gameId: String(g.gameId ?? ''),
    gameStatus: Number(g.gameStatus ?? 1),
    homeTeam: {
      tricode: String(g.homeTeam.teamTricode ?? ''),
      name: String(g.homeTeam.teamName ?? ''),
      score: Number(g.homeTeam.score ?? 0),
      players: mapPlayers(g.homeTeam.players),
    },
    awayTeam: {
      tricode: String(g.awayTeam.teamTricode ?? ''),
      name: String(g.awayTeam.teamName ?? ''),
      score: Number(g.awayTeam.score ?? 0),
      players: mapPlayers(g.awayTeam.players),
    },
  };
}

function normalizePlayerKey(name: string): string {
  return normalizeText(name)
    .replace(/\b(jr|sr|ii|iii|iv)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function findPlayerInBoxscore(
  playerName: string,
  boxscore: BoxscoreGame
): BoxscorePlayer | null {
  const target = normalizePlayerKey(playerName);
  if (!target) return null;
  const allPlayers = [...boxscore.awayTeam.players, ...boxscore.homeTeam.players];

  // 1. Exact normalized match
  const exact = allPlayers.find((p) => normalizePlayerKey(p.name) === target);
  if (exact) return exact;

  // 2. Last name + first initial match
  const targetParts = target.split(' ');
  if (targetParts.length >= 2) {
    const firstInitial = targetParts[0][0];
    const lastName = targetParts[targetParts.length - 1];
    const fuzzy = allPlayers.find((p) => {
      const parts = normalizePlayerKey(p.name).split(' ');
      return (
        parts.length >= 2 &&
        parts[parts.length - 1] === lastName &&
        parts[0][0] === firstInitial
      );
    });
    if (fuzzy) return fuzzy;
  }

  return null;
}

function resolveBetTeamTricode(bet: PaperBet, boxscore: BoxscoreGame): string | null {
  if (
    bet.teamTricode &&
    (bet.teamTricode === boxscore.awayTeam.tricode ||
      bet.teamTricode === boxscore.homeTeam.tricode)
  ) {
    return bet.teamTricode;
  }

  for (const candidate of [bet.outcomeLabel, bet.betLabel]) {
    const resolved = resolveTeamTricode(candidate);
    if (
      resolved &&
      (resolved === boxscore.awayTeam.tricode || resolved === boxscore.homeTeam.tricode)
    ) {
      return resolved;
    }
    const norm = normalizeText(candidate);
    if (norm.includes(normalizeText(boxscore.awayTeam.name)) || norm.includes(boxscore.awayTeam.tricode.toLowerCase())) {
      return boxscore.awayTeam.tricode;
    }
    if (norm.includes(normalizeText(boxscore.homeTeam.name)) || norm.includes(boxscore.homeTeam.tricode.toLowerCase())) {
      return boxscore.homeTeam.tricode;
    }
  }
  return null;
}

function parseSignedSpreadFromText(text: string): number | null {
  const match = text.match(/([+-]\d+(?:\.\d+)?)/);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) ? num : null;
}

function detectOverUnder(bet: PaperBet): 'over' | 'under' | null {
  const outcomeLower = bet.outcomeLabel.trim().toLowerCase();
  if (outcomeLower === 'yes' || outcomeLower.startsWith('yes ')) return 'over';
  if (outcomeLower === 'no' || outcomeLower.startsWith('no ')) return 'under';
  const combined = `${bet.outcomeLabel} ${bet.betLabel}`.toLowerCase();
  if (/\bover\b/.test(combined) || /\bo\s*\d/.test(combined)) return 'over';
  if (/\bunder\b/.test(combined) || /\bu\s*\d/.test(combined)) return 'under';
  return null;
}

/**
 * Parses ESPN's live NBA game summary payload into our BoxscoreGame shape.
 */
export function parseEspnBoxscore(raw: unknown, fallbackGameId = ''): BoxscoreGame | null {
  const root = raw as {
    header?: {
      id?: string;
      competitions?: Array<{
        status?: { type?: { state?: string; completed?: boolean } };
        competitors?: Array<{
          homeAway?: string;
          score?: string | number;
          team?: { abbreviation?: string; name?: string; displayName?: string };
        }>;
      }>;
    };
    boxscore?: {
      players?: Array<{
        team?: { abbreviation?: string; displayName?: string };
        statistics?: Array<{
          labels?: string[];
          athletes?: Array<{
            didNotPlay?: boolean;
            athlete?: { displayName?: string };
            stats?: string[];
          }>;
        }>;
      }>;
    };
  };

  const comp = root?.header?.competitions?.[0];
  if (!comp || !Array.isArray(comp.competitors)) return null;

  const awayComp = comp.competitors.find((c) => c.homeAway === 'away');
  const homeComp = comp.competitors.find((c) => c.homeAway === 'home');
  if (!awayComp || !homeComp) return null;

  const state = comp.status?.type?.state;
  const completed = comp.status?.type?.completed === true || state === 'post';
  const gameStatus = completed ? 3 : state === 'in' ? 2 : 1;

  const awayTricode =
    resolveTeamTricode(awayComp.team?.displayName || awayComp.team?.abbreviation || '') ||
    String(awayComp.team?.abbreviation ?? '');
  const homeTricode =
    resolveTeamTricode(homeComp.team?.displayName || homeComp.team?.abbreviation || '') ||
    String(homeComp.team?.abbreviation ?? '');

  const playersByTricode = new Map<string, BoxscorePlayer[]>();
  for (const teamBlock of root.boxscore?.players ?? []) {
    const tricode =
      resolveTeamTricode(teamBlock.team?.displayName || teamBlock.team?.abbreviation || '') ||
      String(teamBlock.team?.abbreviation ?? '');
    const statGroup = teamBlock.statistics?.[0];
    const labels = (statGroup?.labels ?? []).map((l) => l.toUpperCase());
    const minIdx = labels.indexOf('MIN');
    const ptsIdx = labels.indexOf('PTS');
    const rebIdx = labels.indexOf('REB');
    const astIdx = labels.indexOf('AST');

    const players: BoxscorePlayer[] = (statGroup?.athletes ?? []).map((a) => {
      const vals = a.stats ?? [];
      const minVal = minIdx >= 0 ? vals[minIdx] ?? '' : '';
      const pts = ptsIdx >= 0 ? Number(vals[ptsIdx]) || 0 : 0;
      const reb = rebIdx >= 0 ? Number(vals[rebIdx]) || 0 : 0;
      const ast = astIdx >= 0 ? Number(vals[astIdx]) || 0 : 0;
      const played =
        !a.didNotPlay &&
        (Number(minVal) > 0 || parseMinutesPlayed(minVal) || pts > 0 || reb > 0 || ast > 0);
      return {
        name: String(a.athlete?.displayName ?? '').trim(),
        points: pts,
        rebounds: reb,
        assists: ast,
        played,
      };
    });

    playersByTricode.set(tricode, players);
  }

  return {
    gameId: String(root.header?.id ?? fallbackGameId),
    gameStatus,
    awayTeam: {
      tricode: awayTricode,
      name: String(awayComp.team?.name ?? awayTricode),
      score: Number(awayComp.score ?? 0),
      players: playersByTricode.get(awayTricode) ?? [],
    },
    homeTeam: {
      tricode: homeTricode,
      name: String(homeComp.team?.name ?? homeTricode),
      score: Number(homeComp.score ?? 0),
      players: playersByTricode.get(homeTricode) ?? [],
    },
  };
}

/**
 * Grades a paper bet against a finished NBA boxscore (gameStatus === 3).
 * Returns null if the game is not yet final or cannot be deterministically graded.
 */
export function gradePaperBet(bet: PaperBet, boxscore: BoxscoreGame): GradeResult | null {
  if (boxscore.gameStatus !== 3) return null;

  const awayScore = boxscore.awayTeam.score;
  const homeScore = boxscore.homeTeam.score;
  const finalStr = `Final ${boxscore.awayTeam.tricode} ${awayScore}-${homeScore} ${boxscore.homeTeam.tricode}`;

  if (bet.marketType === 'moneyline') {
    const team = resolveBetTeamTricode(bet, boxscore);
    if (!team) return null;
    const isAway = team === boxscore.awayTeam.tricode;
    const myScore = isAway ? awayScore : homeScore;
    const oppScore = isAway ? homeScore : awayScore;
    const status: 'won' | 'lost' | 'push' =
      myScore > oppScore ? 'won' : myScore < oppScore ? 'lost' : 'push';
    return {
      status,
      settlementNote: finalStr,
      profit: computeSettledProfit(status, bet.stake, bet.marketProb),
    };
  }

  if (bet.marketType === 'spreads') {
    const team = resolveBetTeamTricode(bet, boxscore);
    if (!team) return null;
    const isAway = team === boxscore.awayTeam.tricode;
    const myScore = isAway ? awayScore : homeScore;
    const oppScore = isAway ? homeScore : awayScore;

    // Prefer explicit signed spread from outcomeLabel/betLabel; fall back to bet.line
    let signedSpread =
      parseSignedSpreadFromText(bet.outcomeLabel) ??
      parseSignedSpreadFromText(bet.betLabel);

    if (signedSpread === null && bet.line !== null) {
      // Check if marketQuestion specifies a favorite with a negative line
      const qSpread = parseSignedSpreadFromText(bet.marketQuestion);
      const qTeam = resolveTeamTricode(bet.marketQuestion);
      if (qSpread !== null && qTeam) {
        signedSpread = qTeam === team ? qSpread : -qSpread;
      } else {
        signedSpread = bet.line;
      }
    }

    if (signedSpread === null) return null;

    const marginWithSpread = myScore + signedSpread - oppScore;
    const status: 'won' | 'lost' | 'push' =
      marginWithSpread > 0 ? 'won' : marginWithSpread < 0 ? 'lost' : 'push';
    const spreadFormatted = signedSpread > 0 ? `+${signedSpread}` : `${signedSpread}`;
    return {
      status,
      settlementNote: `${finalStr} (${team} ${spreadFormatted})`,
      profit: computeSettledProfit(status, bet.stake, bet.marketProb),
    };
  }

  if (bet.marketType === 'totals') {
    const side = detectOverUnder(bet);
    const line = bet.line;
    if (!side || line === null) return null;
    const total = awayScore + homeScore;
    let status: 'won' | 'lost' | 'push';
    if (total === line) {
      status = 'push';
    } else if (side === 'over') {
      status = total > line ? 'won' : 'lost';
    } else {
      status = total < line ? 'won' : 'lost';
    }
    return {
      status,
      settlementNote: `${finalStr} (Total ${total}, line ${line})`,
      profit: computeSettledProfit(status, bet.stake, bet.marketProb),
    };
  }

  // Player props: points, rebounds, assists
  if (
    bet.marketType === 'points' ||
    bet.marketType === 'rebounds' ||
    bet.marketType === 'assists'
  ) {
    const side = detectOverUnder(bet);
    const line = bet.line;
    const playerName = bet.playerName;
    if (!side || line === null || !playerName) return null;

    const player = findPlayerInBoxscore(playerName, boxscore);
    if (!player || !player.played) {
      return {
        status: 'push',
        settlementNote: `${playerName}: DNP (void/push)`,
        profit: 0,
      };
    }

    const statVal =
      bet.marketType === 'points'
        ? player.points
        : bet.marketType === 'rebounds'
        ? player.rebounds
        : player.assists;
    const unit =
      bet.marketType === 'points'
        ? 'pts'
        : bet.marketType === 'rebounds'
        ? 'reb'
        : 'ast';

    let status: 'won' | 'lost' | 'push';
    if (statVal === line) {
      status = 'push';
    } else if (side === 'over') {
      status = statVal > line ? 'won' : 'lost';
    } else {
      status = statVal < line ? 'won' : 'lost';
    }

    return {
      status,
      settlementNote: `${player.name}: ${statVal} ${unit}, line ${line}`,
      profit: computeSettledProfit(status, bet.stake, bet.marketProb),
    };
  }

  return null;
}
