import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const GEMINI_MODEL = 'gemini-4-hydrogen';

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface ExplainRequestBody {
  process?: string;
  materialName?: string;
  findingTitle?: string;
  category?: string;
  severity?: string;
  regionLabel?: string;
  explanationLevel?: string;
  whatDetected?: string;
  whyItMatters?: string;
  recommendedAction?: string;
  verificationSteps?: string;
  measurements?: Array<{
    label: string;
    value: string;
    classification: string;
  }>;
  assumptions?: string[];
  limitations?: string[];
}

interface ChangeRephraseRequestBody {
  process?: string;
  explanationLevel?: string;
  deterministicSummary?: string;
  weightChanges?: string[];
  optionALabel?: string;
  optionBLabel?: string;
  keyDeltas?: string[];
}

function isNonEmptyString(value: unknown, maxLen = 400): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLen;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  });

  app.post('/api/advisor/explain', async (req: Request, res: Response) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini explanation service is not configured. Using deterministic engineering explanation.',
      });
      return;
    }

    const body = (req.body ?? {}) as ExplainRequestBody;
    if (
      !isNonEmptyString(body.findingTitle, 200) ||
      !isNonEmptyString(body.whatDetected, 800) ||
      !isNonEmptyString(body.whyItMatters, 800) ||
      !isNonEmptyString(body.recommendedAction, 800)
    ) {
      res.status(400).json({ error: 'Invalid finding payload.' });
      return;
    }

    const level =
      body.explanationLevel === 'TECHNICAL' || body.explanationLevel === 'DETAILED'
        ? body.explanationLevel
        : 'SIMPLE';

    const safeMeasurements = Array.isArray(body.measurements)
      ? body.measurements.slice(0, 12).map((m) => ({
          label: String(m.label ?? '').slice(0, 80),
          value: String(m.value ?? '').slice(0, 80),
          classification: String(m.classification ?? '').slice(0, 32),
        }))
      : [];

    const safeAssumptions = Array.isArray(body.assumptions)
      ? body.assumptions.slice(0, 6).map((a) => String(a).slice(0, 200))
      : [];

    const safeLimitations = Array.isArray(body.limitations)
      ? body.limitations.slice(0, 6).map((l) => String(l).slice(0, 200))
      : [];

    const systemInstruction = [
      'You are an additive manufacturing engineering explainer for PrintSight.',
      'Rewrite the provided verified engineering finding clearly for the requested reading depth (SIMPLE, DETAILED, or TECHNICAL).',
      'STRICT INTEGRITY RULES:',
      '1. NEVER invent, alter, round differently, or fabricate any measurement, angle, area, mass, cost, or dimension.',
      '2. NEVER invent print failure probabilities, success rates, or confidence percentages.',
      '3. NEVER apply FDM sacrificial support rules to MJF powder-bed processes.',
      '4. Only reference values explicitly present in the provided JSON input.',
      '5. Keep each field concise (1-3 sentences max).',
    ].join('\n');

    const promptPayload = JSON.stringify({
      process: String(body.process ?? 'FDM').slice(0, 16),
      materialName: String(body.materialName ?? '').slice(0, 80),
      findingTitle: body.findingTitle,
      severity: String(body.severity ?? 'MODERATE').slice(0, 16),
      regionLabel: String(body.regionLabel ?? 'Model').slice(0, 120),
      explanationLevel: level,
      verifiedFinding: {
        whatDetected: body.whatDetected,
        whyItMatters: body.whyItMatters,
        recommendedAction: body.recommendedAction,
        verificationSteps: String(body.verificationSteps ?? '').slice(0, 600),
      },
      verifiedMeasurements: safeMeasurements,
      assumptions: safeAssumptions,
      limitations: safeLimitations,
    });

    try {
      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: `Explain this verified manufacturing finding at depth ${level}:\n${promptPayload}`,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              whatDetected: { type: Type.STRING },
              whyItMatters: { type: Type.STRING },
              recommendedAction: { type: Type.STRING },
              verificationSteps: { type: Type.STRING },
            },
            required: ['whatDetected', 'whyItMatters', 'recommendedAction', 'verificationSteps'],
          },
        },
      });

      const raw = (response.text ?? '').trim();
      if (!raw) {
        res.status(502).json({ error: 'Empty response from Gemini.' });
        return;
      }

      const parsed = JSON.parse(raw) as {
        whatDetected?: string;
        whyItMatters?: string;
        recommendedAction?: string;
        verificationSteps?: string;
      };

      res.json({
        modelName: GEMINI_MODEL,
        explanation: {
          whatDetected: String(parsed.whatDetected ?? ''),
          whyItMatters: String(parsed.whyItMatters ?? ''),
          recommendedAction: String(parsed.recommendedAction ?? ''),
          verificationSteps: String(parsed.verificationSteps ?? ''),
        },
      });
    } catch (err) {
      console.error('Gemini advisor explanation error:', err);
      res.status(503).json({
        error: 'Gemini explanation request failed. Falling back to deterministic engineering explanation.',
      });
    }
  });

  app.post('/api/decision-lab/rephrase', async (req: Request, res: Response) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini service is not configured. Using deterministic explanation.',
      });
      return;
    }

    const body = (req.body ?? {}) as ChangeRephraseRequestBody;
    if (!isNonEmptyString(body.deterministicSummary, 1200)) {
      res.status(400).json({ error: 'Invalid decision comparison payload.' });
      return;
    }

    const systemInstruction = [
      'You are an explainable decision-support writer for PrintSight Decision Lab.',
      'Improve the clarity of the provided deterministic trade-off explanation in plain language (2-4 short sentences).',
      'STRICT RULES:',
      '1. NEVER invent or change any number, unit, percentage, or orientation angle.',
      '2. NEVER claim a heuristic score is a guaranteed global optimum or statistical failure probability.',
      '3. Always state what trade-off is being accepted.',
    ].join('\n');

    try {
      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: JSON.stringify({
          process: String(body.process ?? 'FDM').slice(0, 16),
          explanationLevel: String(body.explanationLevel ?? 'SIMPLE').slice(0, 16),
          deterministicSummary: body.deterministicSummary,
          weightChanges: Array.isArray(body.weightChanges)
            ? body.weightChanges.slice(0, 6).map((w) => String(w).slice(0, 140))
            : [],
          optionALabel: String(body.optionALabel ?? '').slice(0, 100),
          optionBLabel: String(body.optionBLabel ?? '').slice(0, 100),
          keyDeltas: Array.isArray(body.keyDeltas)
            ? body.keyDeltas.slice(0, 8).map((d) => String(d).slice(0, 140))
            : [],
        }),
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              tradeOffHighlight: { type: Type.STRING },
            },
            required: ['summary', 'tradeOffHighlight'],
          },
        },
      });

      const raw = (response.text ?? '').trim();
      const parsed = JSON.parse(raw) as { summary?: string; tradeOffHighlight?: string };
      res.json({
        modelName: GEMINI_MODEL,
        summary: String(parsed.summary ?? ''),
        tradeOffHighlight: String(parsed.tradeOffHighlight ?? ''),
      });
    } catch (err) {
      console.error('Gemini decision-lab rephrase error:', err);
      res.status(503).json({
        error: 'Gemini rephrase unavailable. Using deterministic explanation.',
      });
    }
  });

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    // HMR & WebSockets are disabled in AI Studio preview (only port 3000 is exposed externally).
    // Serve a zero-WebSocket Vite dev client shim so CSS hot-injection & createHotContext work
    // cleanly without attempting blocked wss://...:24678 connections.
    const NO_WS_VITE_CLIENT = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`.trim();

    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(NO_WS_VITE_CLIENT);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PrintSight server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PrintSight server:', err);
  process.exit(1);
});
