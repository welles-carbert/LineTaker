import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AIPick,
  ConfidenceLevel,
  GroundingCitation,
  LiveGame,
  NormalizedMarket,
  PaperBet,
  PicksResponse,
  RiskLevel,
  SportsMarketType,
  StakeRange,
} from '../src/types.ts';
import {
  clamp,
  computeExpectedValue,
  computeTakeAtOdds,
  probToAmericanOdds,
  scaleStakeForEdge,
  STAKE_RANGES,
} from '../src/utils/bettingMath.ts';
import { resolveTeamTricode } from '../src/utils/parsers.ts';

const MODEL_NAME = 'gemini-4-hydrogen';

const GAME_LINE_TYPES = new Set<SportsMarketType>(['moneyline', 'spreads', 'totals']);

let aiClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets.'
    );
  }
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiClient;
}

function isSafeHttpUrl(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function extractGroundingCitations(response: unknown): GroundingCitation[] {
  const resp = response as {
    candidates?: Array<{
      groundingMetadata?: {
        groundingChunks?: Array<{
          web?: { uri?: string; title?: string };
        }>;
      };
    }>;
  };
  const chunks = resp?.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const citations: GroundingCitation[] = [];

  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title;
    if (uri && isSafeHttpUrl(uri) && !seen.has(uri)) {
      seen.add(uri);
      citations.push({
        uri,
        title: title?.trim() || new URL(uri).hostname,
      });
    }
  }
  return citations;
}

interface GeminiRawPick {
  betLabel: string;
  gameId: string;
  marketId: string;
  outcomeIndex: number;
  aiProb: number;
  confidence: ConfidenceLevel;
  pros: string[];
  cons: string[];
  newsNote?: string;
}

function parseJsonFromText(text: string): { picks?: GeminiRawPick[] } {
  const trimmed = text.trim();
  // Strip optional markdown fences
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as { picks?: GeminiRawPick[] };
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as {
        picks?: GeminiRawPick[];
      };
    }
    throw new Error('AI returned unreadable JSON output. Please try again.');
  }
}

const PICKS_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    picks: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          betLabel: {
            type: Type.STRING,
            description:
              'Concise human-readable bet label, e.g. "BOS -4.5" or "LeBron James Over 25.5 Points".',
          },
          gameId: {
            type: Type.STRING,
            description: 'Exact gameId from the provided games list.',
          },
          marketId: {
            type: Type.STRING,
            description: 'Exact marketId from the provided markets list for that game.',
          },
          outcomeIndex: {
            type: Type.INTEGER,
            description: '0-based index into that market outcomes array.',
          },
          aiProb: {
            type: Type.NUMBER,
            description:
              'Your estimated true win probability as a percentage from 1 to 99 (e.g. 61.5).',
          },
          confidence: {
            type: Type.STRING,
            description: 'One of "low", "medium", or "high".',
          },
          pros: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '2 to 3 concise factual reasons supporting this pick.',
          },
          cons: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '2 to 3 concise factual risks or counterarguments.',
          },
          newsNote: {
            type: Type.STRING,
            description:
              'Optional short citation of recent rest/lineup news found via Google Search.',
          },
        },
        required: [
          'betLabel',
          'gameId',
          'marketId',
          'outcomeIndex',
          'aiProb',
          'confidence',
          'pros',
          'cons',
        ],
      },
    },
  },
  required: ['picks'],
};

export interface FindBestBetsParams {
  games: LiveGame[];
  allowedBetTypes: SportsMarketType[];
  stakeRange: StakeRange;
  riskLevel: RiskLevel;
}

let searchGroundingCooldownUntil = 0;

function isSearchGroundingQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('400') ||
    msg.toLowerCase().includes('google search') ||
    msg.toLowerCase().includes('tool')
  );
}

function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number; status?: string; message?: string } };
    if (parsed?.error?.status === 'RESOURCE_EXHAUSTED' || parsed?.error?.code === 429) {
      return 'Gemini API quota exceeded. Please try again shortly or select a billing-enabled API key in Settings > Secrets.';
    }
    if (parsed?.error?.status === 'PERMISSION_DENIED' || parsed?.error?.code === 403) {
      return 'Gemini API key permission denied. Check your API key in Settings > Secrets.';
    }
    if (parsed?.error?.message) {
      return parsed.error.message;
    }
  } catch {
    // Not JSON
  }
  return raw;
}

export async function findBestBets(params: FindBestBetsParams): Promise<PicksResponse> {
  const ai = getAiClient();
  const { games, allowedBetTypes, stakeRange, riskLevel } = params;

  const effectiveAllowed = new Set<SportsMarketType>(
    riskLevel === 'low'
      ? allowedBetTypes.filter((t) => GAME_LINE_TYPES.has(t))
      : allowedBetTypes
  );

  // Build exact structured market lookup & transparent aiInput
  const marketLookup = new Map<
    string,
    { game: LiveGame; market: NormalizedMarket }
  >();

  const selectBalancedMarkets = (markets: NormalizedMarket[]): NormalizedMarket[] => {
    const perTypeLimit: Record<SportsMarketType, number> = {
      moneyline: 2,
      spreads: 6,
      totals: 6,
      points: 8,
      rebounds: 6,
      assists: 6,
    };
    const byType = new Map<SportsMarketType, NormalizedMarket[]>();
    for (const m of markets) {
      if (!effectiveAllowed.has(m.marketType)) continue;
      const list = byType.get(m.marketType) ?? [];
      list.push(m);
      byType.set(m.marketType, list);
    }
    const picked: NormalizedMarket[] = [];
    for (const [type, list] of byType.entries()) {
      const sorted = [...list].sort((a, b) => {
        const aDefault = a.outcomes.every((o) => Math.abs(o.prob - 0.5) < 0.001) ? 1 : 0;
        const bDefault = b.outcomes.every((o) => Math.abs(o.prob - 0.5) < 0.001) ? 1 : 0;
        if (aDefault !== bDefault) return aDefault - bDefault;
        const aDist = Math.abs((a.outcomes[0]?.prob ?? 0.5) - 0.5);
        const bDist = Math.abs((b.outcomes[0]?.prob ?? 0.5) - 0.5);
        return aDist - bDist;
      });
      picked.push(...sorted.slice(0, perTypeLimit[type] ?? 6));
    }
    return picked;
  };

  const gamesForPrompt = games
    .map((game) => {
      const eligibleMarkets = selectBalancedMarkets(game.markets);

      for (const m of eligibleMarkets) {
        marketLookup.set(`${game.gameId}::${m.id}`, { game, market: m });
      }

      return {
        gameId: game.gameId,
        matchup: `${game.awayTeam.tricode} @ ${game.homeTeam.tricode}`,
        gameDate: game.gameDate,
        status: game.gameStatusText,
        awayTeam: {
          tricode: game.awayTeam.tricode,
          name: `${game.awayTeam.city} ${game.awayTeam.name}`.trim(),
          record: `${game.awayTeam.wins}-${game.awayTeam.losses}`,
        },
        homeTeam: {
          tricode: game.homeTeam.tricode,
          name: `${game.homeTeam.city} ${game.homeTeam.name}`.trim(),
          record: `${game.homeTeam.wins}-${game.homeTeam.losses}`,
        },
        injuries: game.injuries.map((inj) => ({
          team: inj.teamTricode,
          player: inj.playerName,
          pos: inj.position,
          status: inj.status,
          detail: inj.detail,
        })),
        markets: eligibleMarkets.map((m) => ({
          marketId: m.id,
          type: m.marketType,
          question: m.question,
          line: m.line,
          playerName: m.playerName,
          outcomes: m.outcomes.map((o, idx) => ({
            outcomeIndex: idx,
            label: o.label,
            marketProbPct: Number((o.prob * 100).toFixed(1)),
            americanOdds: o.americanOdds,
          })),
        })),
      };
    })
    .filter((g) => g.markets.length > 0);

  const [minStake, maxStake] = STAKE_RANGES[stakeRange];
  const riskGuidance =
    riskLevel === 'low'
      ? 'LOW RISK: Game lines ONLY (moneyline, spreads, totals). Favor higher-probability, lower-variance edges with strong injury/rest clarity.'
      : riskLevel === 'medium'
      ? 'MEDIUM RISK: Balanced blend of game lines and player props with solid mispricing and manageable variance.'
      : 'HIGH RISK: All eligible markets including underdogs, alt spreads, and high-upside player props where market probability understates true ceiling.';

  const aiInput = {
    generatedForDate: games[0]?.gameDate ?? new Date().toISOString().slice(0, 10),
    riskLevel,
    riskGuidance,
    stakeRange,
    allowedBetTypes: Array.from(effectiveAllowed),
    games: gamesForPrompt,
  };

  if (gamesForPrompt.length === 0) {
    throw new Error(
      riskLevel === 'low'
        ? 'No eligible game-line markets (Moneyline, Spread, Total) were found for the selected games. Try selecting more games or switching risk level.'
        : 'No active Polymarket markets match the selected games and bet types.'
    );
  }

  const targetCount = Math.min(5, marketLookup.size);

  const systemInstruction = `You are LineTaker, a disciplined NBA quantitative betting analyst for a paper-betting analytics dashboard.
STRICT RULES:
1. Choose the top ${targetCount} bets strictly from the markets listed in the provided JSON payload. NEVER invent a game, player, marketId, line, stat, or outcome.
2. Every pick MUST reference an exact gameId, marketId, and outcomeIndex present in the payload.
3. MAX 2 PICKS PER GAME (gameId).
4. Respect the risk level:
   - low: game lines ONLY (moneyline, spreads, totals) — never pick points/rebounds/assists.
   - medium: balanced game lines and player props.
   - high: include higher-upside / higher-variance value spots where justified.
5. If Google Search is available, check breaking NBA news from today (late injury updates, rest / load management, back-to-backs, starting lineup changes) for these teams and mention anything relevant in newsNote and pros/cons. Do NOT fabricate news if search is unavailable.
6. Keep aiProb realistic and calibrated (typically 2 to 10 percentage points of edge over marketProbPct—never absurd 95% claims on coinflips).
7. Provide 2-3 crisp, concrete pros and 2-3 crisp, concrete cons grounded in records, injuries, matchups, and any verified today's news.
8. Return strictly valid JSON matching the requested schema.`;

  const userPrompt = `Analyze tonight's live NBA slate below and return the top ${targetCount} highest-value paper bets (stake range ${stakeRange}, $${minStake}–$${maxStake}):\n\n${JSON.stringify(aiInput, null, 2)}`;

  let rawText = '';
  let citations: GroundingCitation[] = [];
  let warning: string | undefined;

  const canTrySearch = Date.now() >= searchGroundingCooldownUntil;
  let searchSucceeded = false;

  if (canTrySearch) {
    try {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: userPrompt,
        config: {
          systemInstruction,
          tools: [{ googleSearch: {} }],
          responseMimeType: 'application/json',
          responseSchema: PICKS_RESPONSE_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        },
      });
      rawText = response.text ?? '';
      citations = extractGroundingCitations(response);
      searchSucceeded = true;
    } catch (err) {
      if (!isSearchGroundingQuotaError(err)) {
        throw new Error(formatGeminiError(err));
      }
      searchGroundingCooldownUntil = Date.now() + 5 * 60_000;
    }
  }

  if (!searchSucceeded) {
    try {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: userPrompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: PICKS_RESPONSE_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        },
      });
      rawText = response.text ?? '';
      warning =
        'Google Search grounding is currently rate-limited on this API key; picks were generated from live NBA, Polymarket, and ESPN injury feeds.';
    } catch (fallbackErr) {
      throw new Error(formatGeminiError(fallbackErr));
    }
  }

  const parsed = parseJsonFromText(rawText);
  const rawPicks = Array.isArray(parsed.picks) ? parsed.picks : [];

  // Post-validate strictly against real live market data, max 2 per game, no duplicates, risk level
  const perGameCount = new Map<string, number>();
  const usedMarkets = new Set<string>();
  const validatedDrafts: Array<{
    raw: GeminiRawPick;
    game: LiveGame;
    market: NormalizedMarket;
    outcomeIdx: number;
    marketProbPct: number;
    aiProbPct: number;
    edgePoints: number;
  }> = [];

  for (const item of rawPicks) {
    if (!item || typeof item.gameId !== 'string' || typeof item.marketId !== 'string') continue;
    const key = `${item.gameId}::${item.marketId}`;
    if (usedMarkets.has(key)) continue;

    const entry = marketLookup.get(key);
    if (!entry) continue;

    if (riskLevel === 'low' && !GAME_LINE_TYPES.has(entry.market.marketType)) continue;

    const count = perGameCount.get(item.gameId) ?? 0;
    if (count >= 2) continue;

    const outcomeIdx = Number.isInteger(item.outcomeIndex) ? item.outcomeIndex : 0;
    if (outcomeIdx < 0 || outcomeIdx >= entry.market.outcomes.length) continue;

    const marketOutcome = entry.market.outcomes[outcomeIdx];
    const marketProbPct = Number((marketOutcome.prob * 100).toFixed(1));
    const aiProbPct = Number(clamp(Number(item.aiProb) || marketProbPct, 2, 98).toFixed(1));
    const edgePoints = Number((aiProbPct - marketProbPct).toFixed(1));

    usedMarkets.add(key);
    perGameCount.set(item.gameId, count + 1);
    validatedDrafts.push({
      raw: item,
      game: entry.game,
      market: entry.market,
      outcomeIdx,
      marketProbPct,
      aiProbPct,
      edgePoints,
    });

    if (validatedDrafts.length >= 5) break;
  }

  if (validatedDrafts.length === 0) {
    throw new Error(
      'Gemini could not match any valid picks to tonight’s active Polymarket lines. Try refreshing live data and running again.'
    );
  }

  // Sort highest edge first so #1 is the strongest play
  validatedDrafts.sort((a, b) => b.edgePoints - a.edgePoints);

  const allEdges = validatedDrafts.map((d) => d.edgePoints);
  const generatedAt = new Date().toISOString();

  const picks: AIPick[] = validatedDrafts.map((d, idx) => {
    const outcome = d.market.outcomes[d.outcomeIdx];
    const stake = scaleStakeForEdge(d.edgePoints, stakeRange, allEdges);
    const { expectedValuePct, expectedValueDollars } = computeExpectedValue(
      d.aiProbPct,
      d.marketProbPct,
      stake
    );
    const takeAtOdds = computeTakeAtOdds(d.aiProbPct, d.marketProbPct);
    const confidence: ConfidenceLevel =
      d.raw.confidence === 'high' || d.raw.confidence === 'medium' || d.raw.confidence === 'low'
        ? d.raw.confidence
        : d.edgePoints >= 6
        ? 'high'
        : d.edgePoints >= 3
        ? 'medium'
        : 'low';

    let teamTricode: string | null = null;
    if (d.market.marketType === 'moneyline' || d.market.marketType === 'spreads') {
      const resolved =
        resolveTeamTricode(outcome.label) ?? resolveTeamTricode(d.raw.betLabel);
      if (
        resolved === d.game.awayTeam.tricode ||
        resolved === d.game.homeTeam.tricode
      ) {
        teamTricode = resolved;
      }
    }

    const pros = (Array.isArray(d.raw.pros) ? d.raw.pros : [])
      .map((s) => String(s).trim())
      .filter(Boolean)
      .slice(0, 3);
    const cons = (Array.isArray(d.raw.cons) ? d.raw.cons : [])
      .map((s) => String(s).trim())
      .filter(Boolean)
      .slice(0, 3);

    return {
      id: `pick-${Date.now()}-${idx + 1}`,
      rank: idx + 1,
      betLabel: String(d.raw.betLabel || `${d.market.question} — ${outcome.label}`).trim(),
      game: `${d.game.awayTeam.tricode} @ ${d.game.homeTeam.tricode}`,
      gameId: d.game.gameId,
      gameDate: d.game.gameDate,
      awayTricode: d.game.awayTeam.tricode,
      homeTricode: d.game.homeTeam.tricode,
      marketId: d.market.id,
      marketQuestion: d.market.question,
      marketType: d.market.marketType,
      outcomeLabel: outcome.label,
      line: d.market.line,
      playerName: d.market.playerName,
      teamTricode,
      marketProb: d.marketProbPct,
      marketOdds: outcome.americanOdds || probToAmericanOdds(outcome.prob),
      aiProb: d.aiProbPct,
      edgePoints: d.edgePoints,
      expectedValuePct,
      expectedValueDollars,
      confidence,
      stake,
      takeAtOdds,
      pros: pros.length > 0 ? pros : ['Positive projected edge over Polymarket implied odds.'],
      cons: cons.length > 0 ? cons : ['NBA single-game shooting and lineup variance remains a factor.'],
      newsNote: d.raw.newsNote ? String(d.raw.newsNote).trim() : undefined,
    };
  });

  return {
    generatedAt,
    picks,
    citations,
    aiInput,
    warning,
  };
}

export interface ChatRequestContext {
  games: LiveGame[];
  picks: AIPick[];
  paperBets: PaperBet[];
}

export async function streamChatReply(
  messages: Array<{ role: 'user' | 'assistant'; content: string }>,
  context: ChatRequestContext,
  onChunk: (text: string) => void,
  onCitations: (citations: GroundingCitation[]) => void
): Promise<void> {
  const ai = getAiClient();

  const compactSlate = context.games.map((g) => ({
    matchup: `${g.awayTeam.tricode} (${g.awayTeam.wins}-${g.awayTeam.losses}) @ ${g.homeTeam.tricode} (${g.homeTeam.wins}-${g.homeTeam.losses})`,
    status: g.gameStatusText,
    score: g.gameStatus > 1 ? `${g.awayTeam.score}-${g.homeTeam.score}` : undefined,
    injuries: g.injuries.slice(0, 8).map((i) => `${i.teamTricode} ${i.playerName} (${i.status})`),
    markets: g.markets.slice(0, 12).map((m) => ({
      type: m.marketType,
      q: m.question,
      outcomes: m.outcomes.map((o) => `${o.label} ${(o.prob * 100).toFixed(1)}% (${o.americanOdds})`),
    })),
  }));

  const compactPicks = context.picks.map((p) => ({
    rank: p.rank,
    bet: p.betLabel,
    game: p.game,
    marketProb: `${p.marketProb}%`,
    aiProb: `${p.aiProb}%`,
    edge: `+${p.edgePoints} pts`,
    stake: `$${p.stake}`,
    takeAt: p.takeAtOdds,
    pros: p.pros,
    cons: p.cons,
  }));

  const systemInstruction = `You are LineTaker's NBA betting analyst assistant (paper betting only).
Answer plain-English questions about tonight's NBA games, injuries, Polymarket lines, and the user's current AI picks.
Rules:
- Ground your answers in the live slate and picks JSON below. NEVER invent lines, scores, or stats.
- Use Google Search when available for latest NBA injury/rest/lineup news and cite sources naturally.
- Be concise, direct, and analytical—like a sharp quantitative NBA analyst. Use plain text and short bullet points when listing comparisons.

TONIGHT'S LIVE SLATE:
${JSON.stringify(compactSlate)}

CURRENT AI PICKS:
${JSON.stringify(compactPicks)}`;

  const contents = messages.slice(-12).map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const runStream = async (useSearch: boolean) => {
    const stream = await ai.models.generateContentStream({
      model: MODEL_NAME,
      contents,
      config: {
        systemInstruction,
        ...(useSearch ? { tools: [{ googleSearch: {} }] } : {}),
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const citationMap = new Map<string, GroundingCitation>();
    let emittedAny = false;

    for await (const chunk of stream) {
      if (chunk.text) {
        emittedAny = true;
        onChunk(chunk.text);
      }
      for (const c of extractGroundingCitations(chunk)) {
        citationMap.set(c.uri, c);
      }
    }

    if (citationMap.size > 0) {
      onCitations(Array.from(citationMap.values()));
    }
    return emittedAny;
  };

  const canTrySearch = Date.now() >= searchGroundingCooldownUntil;
  if (canTrySearch) {
    try {
      await runStream(true);
      return;
    } catch (err) {
      if (!isSearchGroundingQuotaError(err)) {
        throw new Error(formatGeminiError(err));
      }
      searchGroundingCooldownUntil = Date.now() + 5 * 60_000;
    }
  }

  try {
    await runStream(false);
  } catch (fallbackErr) {
    throw new Error(formatGeminiError(fallbackErr));
  }
}
