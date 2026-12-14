import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  GradeResponse,
  GradeUpdate,
  PaperBet,
  RiskLevel,
  SportsMarketType,
  StakeRange,
} from './src/types.ts';
import { STAKE_RANGES } from './src/utils/bettingMath.ts';
import { ALLOWED_MARKET_TYPES } from './src/utils/parsers.ts';
import { gradePaperBet, type BoxscoreGame } from './src/utils/grading.ts';
import { fetchLiveSlate, fetchNbaBoxscore } from './server/liveData.ts';
import { findBestBets, streamChatReply } from './server/geminiService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '2mb' }));

const VALID_RISK_LEVELS = new Set<RiskLevel>(['low', 'medium', 'high']);

// 1. Live NBA + Polymarket + ESPN Slate
app.get('/api/slate', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const slate = await fetchLiveSlate(forceRefresh);
    res.json(slate);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to fetch live slate';
    res.status(500).json({ error: message });
  }
});

// 2. Find Best Bets (Gemini + Google Search grounding)
app.post('/api/picks', async (req, res) => {
  try {
    const body = req.body as {
      selectedGameIds?: unknown;
      betTypes?: unknown;
      stakeRange?: unknown;
      riskLevel?: unknown;
    };

    if (!Array.isArray(body.selectedGameIds) || body.selectedGameIds.length === 0) {
      res.status(400).json({ error: 'Select at least one game before finding best bets.' });
      return;
    }

    const selectedIds = new Set(
      body.selectedGameIds
        .filter((id): id is string => typeof id === 'string')
        .slice(0, 30)
    );

    const rawBetTypes = Array.isArray(body.betTypes) ? body.betTypes : [];
    const allowedBetTypes: SportsMarketType[] =
      rawBetTypes.includes('all') || rawBetTypes.length === 0
        ? Array.from(ALLOWED_MARKET_TYPES)
        : rawBetTypes.filter(
            (t): t is SportsMarketType =>
              typeof t === 'string' && ALLOWED_MARKET_TYPES.has(t as SportsMarketType)
          );

    if (allowedBetTypes.length === 0) {
      res.status(400).json({ error: 'Select at least one valid bet type.' });
      return;
    }

    const stakeRange: StakeRange =
      typeof body.stakeRange === 'string' && body.stakeRange in STAKE_RANGES
        ? (body.stakeRange as StakeRange)
        : '$10-20';

    const riskLevel: RiskLevel =
      typeof body.riskLevel === 'string' && VALID_RISK_LEVELS.has(body.riskLevel as RiskLevel)
        ? (body.riskLevel as RiskLevel)
        : 'medium';

    // Always use real server-fetched live slate
    const slate = await fetchLiveSlate(false);
    const selectedGames = slate.games.filter((g) => selectedIds.has(g.gameId));

    if (selectedGames.length === 0) {
      res.status(400).json({
        error: 'Selected games were not found on the current NBA slate. Refresh and try again.',
      });
      return;
    }

    const result = await findBestBets({
      games: selectedGames,
      allowedBetTypes,
      stakeRange,
      riskLevel,
    });

    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate AI picks';
    res.status(500).json({ error: message });
  }
});

// 3. Grade Finished Games against live NBA Scoreboard & Boxscores
app.post('/api/grade', async (req, res) => {
  try {
    const body = req.body as { bets?: unknown };
    const bets = Array.isArray(body.bets) ? (body.bets as PaperBet[]) : [];
    const pendingBets = bets.filter((b) => b && b.status === 'pending' && typeof b.gameId === 'string');

    const checkedAt = new Date().toISOString();
    if (pendingBets.length === 0) {
      const emptyResp: GradeResponse = { checkedAt, updates: [], errors: [] };
      res.json(emptyResp);
      return;
    }

    // Fetch fresh scoreboard to know which of tonight's games are final (gameStatus === 3)
    const slate = await fetchLiveSlate(true);
    const scoreboardMap = new Map(slate.games.map((g) => [g.gameId, g]));

    const uniqueGameIds = Array.from(new Set(pendingBets.map((b) => b.gameId))).slice(0, 40);
    const boxscoreMap = new Map<string, BoxscoreGame>();
    const errors: string[] = [];

    await Promise.all(
      uniqueGameIds.map(async (gameId) => {
        const sbGame = scoreboardMap.get(gameId);
        // If the game is on tonight's scoreboard and NOT final yet, skip boxscore fetch
        if (sbGame && sbGame.gameStatus !== 3) {
          return;
        }
        try {
          const box = await fetchNbaBoxscore(gameId);
          if (box && box.gameStatus === 3) {
            boxscoreMap.set(gameId, box);
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Boxscore fetch error';
          errors.push(`Game ${gameId}: ${msg}`);
        }
      })
    );

    const updates: GradeUpdate[] = [];
    for (const bet of pendingBets) {
      const box = boxscoreMap.get(bet.gameId);
      if (!box) continue;
      const graded = gradePaperBet(bet, box);
      if (graded) {
        updates.push({
          betId: bet.id,
          status: graded.status,
          settlementNote: graded.settlementNote,
          profit: graded.profit,
          settledAt: checkedAt,
        });
      }
    }

    const response: GradeResponse = { checkedAt, updates, errors };
    res.json(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to grade games';
    res.status(500).json({ error: message });
  }
});

// 4. Streaming Analyst Chat (SSE)
app.post('/api/chat', async (req, res) => {
  const body = req.body as {
    messages?: Array<{ role?: string; content?: string }>;
    picks?: unknown;
    paperBets?: unknown;
  };

  const messages = Array.isArray(body.messages)
    ? body.messages
        .filter(
          (m): m is { role: 'user' | 'assistant'; content: string } =>
            (m.role === 'user' || m.role === 'assistant') &&
            typeof m.content === 'string' &&
            m.content.trim().length > 0
        )
        .map((m) => ({
          role: m.role,
          content: m.content.slice(0, 2000),
        }))
    : [];

  if (messages.length === 0) {
    res.status(400).json({ error: 'Provide at least one message.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const slate = await fetchLiveSlate(false);
    await streamChatReply(
      messages,
      {
        games: slate.games,
        picks: Array.isArray(body.picks) ? (body.picks as PaperBet[]) : [],
        paperBets: Array.isArray(body.paperBets) ? (body.paperBets as PaperBet[]) : [],
      },
      (text) => sendEvent('chunk', { text }),
      (citations) => sendEvent('citations', { citations })
    );
    sendEvent('done', { ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Chat stream failed';
    sendEvent('error', { error: message });
  } finally {
    res.end();
  }
});

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const distPath = path.resolve(__dirname, 'dist');
  const distIndexPath = path.join(distPath, 'index.html');
  const hasDistBuild = fs.existsSync(distIndexPath);
  const isProd =
    hasDistBuild &&
    (process.env.NODE_ENV === 'production' || process.env.npm_lifecycle_event === 'start');

  if (!isProd) {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } catch (err) {
      if (!hasDistBuild) {
        throw err;
      }
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(distIndexPath);
      });
    }
  } else {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(distIndexPath);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LineTaker server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start LineTaker server:', err);
  process.exit(1);
});
