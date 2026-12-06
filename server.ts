import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Structured TETR.IO AI Coach Analysis Endpoint
  app.post('/api/coach/analyze', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini AI Coach requires a configured GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    try {
      const {
        mode = 'sprint40',
        boardAscii = '(Empty Board)',
        activePiece = 'T',
        holdPiece = 'None',
        nextQueue = [],
        stats = {},
        diagnostics = {},
        faultsByPiece = {},
        recentHistory = [],
      } = req.body ?? {};

      const prompt = [
        `You are an X-Rank TETR.IO coach analyzing a player's real session telemetry and board state.`,
        `Be specific, encouraging, direct, and grounded strictly in the provided numbers and board shape.`,
        `Focus on what the player did right AND the exact highest-leverage fix to reach higher TETR.IO ranks (S+, SS, U, X).`,
        `Reference modern TETR.IO techniques where relevant: 2-step finesse, 180-degree SRS+ rotations, 6-3 stacking, lookahead, T-Spin vision, B2B efficiency, downstacking, and Perfect Clear parity.`,
        ``,
        `MODE: ${String(mode)}`,
        `LIVE/RUN STATS: ${JSON.stringify(stats)}`,
        `BOARD DIAGNOSTICS: ${JSON.stringify(diagnostics)}`,
        `FINESSE FAULTS BY PIECE: ${JSON.stringify(faultsByPiece)}`,
        `ACTIVE PIECE: ${String(activePiece)} | HOLD: ${String(holdPiece)} | NEXT: ${Array.isArray(nextQueue) ? nextQueue.slice(0, 5).join(', ') : ''}`,
        `CURRENT BOARD (bottom rows, '.' = empty):\n${String(boardAscii)}`,
        `RECENT SESSION TREND (last runs): ${JSON.stringify(Array.isArray(recentHistory) ? recentHistory.slice(-5) : [])}`,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: prompt,
        config: {
          systemInstruction:
            'You are an elite TETR.IO X-Rank coach. Give crisp, concrete, technically accurate Tetris coaching in structured JSON. Keep bullet points punchy (1-2 sentences each). Never invent stats that were not supplied.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              rankEstimate: {
                type: Type.STRING,
                description: 'Estimated TETR.IO rank tier based on PPS, Finesse, and KPP (e.g., "S+ / SS Tier").',
              },
              summary: {
                type: Type.STRING,
                description: '2-sentence executive summary of the player current form and trajectory.',
              },
              whatYouDidRight: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '2 to 3 specific strengths observed in the player stats, board structure, or trend.',
              },
              topBottleneck: {
                type: Type.STRING,
                description: 'The single biggest bottleneck holding back their next rank jump.',
              },
              actionableFixes: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3 concrete technical adjustments (mentioning 180 rotations, finesse pieces, stacking, or spins as appropriate).',
              },
              recommendedDrill: {
                type: Type.STRING,
                description: 'One exact 10-minute practice drill using this trainer modes (40L Sprint, All Clear, Finesse Drill, or Practice gravity).',
              },
              nextMilestone: {
                type: Type.STRING,
                description: 'Concrete numeric target for their next 5 sessions (e.g. "Sub-45s Sprint with >= 95% Finesse").',
              },
            },
            required: [
              'rankEstimate',
              'summary',
              'whatYouDidRight',
              'topBottleneck',
              'actionableFixes',
              'recommendedDrill',
              'nextMilestone',
            ],
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      const parsed = JSON.parse(rawText);
      res.json({ analysis: parsed });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to reach AI Coach.';
      console.error('[AI Coach /analyze error]', message);
      res.status(502).json({
        error: `AI Coach request failed: ${message}`,
      });
    }
  });

  // Interactive TETR.IO Coach Q&A Endpoint
  app.post('/api/coach/ask', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini AI Coach requires a configured GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    try {
      const { question, context = {} } = req.body ?? {};
      if (!question || typeof question !== 'string' || !question.trim()) {
        res.status(400).json({ error: 'Please enter a question for the AI Coach.' });
        return;
      }

      const prompt = [
        `Player Context: ${JSON.stringify(context)}`,
        ``,
        `Player Question: ${question.trim()}`,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: prompt,
        config: {
          systemInstruction:
            'You are an elite TETR.IO X-Rank Tetris coach. Answer concisely (under 180 words) using plain, practical, high-level advice about SRS+ 180 rotations, 2-step finesse, 6-3 stacking, T-Spins, All Clear setups, DAS/ARR tuning, and downstacking. Personalize your advice using the supplied Player Context stats whenever relevant.',
        },
      });

      res.json({ answer: (response.text ?? '').trim() });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to reach AI Coach.';
      console.error('[AI Coach /ask error]', message);
      res.status(502).json({
        error: `AI Coach request failed: ${message}`,
      });
    }
  });

  // Dev vs Production static/Vite serving
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TETR.LAB server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start TETR.LAB server:', err);
  process.exit(1);
});
