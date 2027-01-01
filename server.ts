import { GoogleGenAI, Type } from '@google/genai';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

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
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    const key = process.env.GEMINI_API_KEY;
    res.json({
      ok: true,
      aiConfigured: Boolean(key && key !== 'MY_GEMINI_API_KEY'),
    });
  });

  app.post('/api/ai/query', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ') || authHeader.length < 20) {
      res.status(401).json({ error: 'Sign in required to use the billing assistant.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    const billingContext = req.body?.billingContext;
    if (!question || question.length > 1000) {
      res.status(400).json({ error: 'Please provide a question under 1000 characters.' });
      return;
    }

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Billing ledger snapshot (amounts in INR rupees):\n${JSON.stringify(
          billingContext ?? {},
          null,
          2
        )}\n\nQuestion: ${question}`,
        config: {
          systemInstruction:
            'You are a precise accounting & freight billing analyst for Aruna Enterprises (Chennai). Answer using ONLY the provided billing ledger snapshot. Format currency in Indian numbering (₹ with lakh/crore grouping) and dates as DD-MM-YYYY. If an invoice has an imported workbook summary discrepancy (e.g. Criticalog AE-59, GLS AE-60, Nexus AE-62), explain both the old workbook summary figure and the corrected annexure sum clearly. Be concise and factual.',
        },
      });

      res.json({ answer: response.text ?? 'No response generated.' });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'AI query failed';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/ai/clean-rows', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ') || authHeader.length < 20) {
      res.status(401).json({ error: 'Sign in required to clean imported rows.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server.',
      });
      return;
    }

    const rows = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 50) : [];
    const knownRoutes = Array.isArray(req.body?.knownRoutes) ? req.body.knownRoutes : [];
    if (rows.length === 0) {
      res.status(400).json({ error: 'No rows provided for cleaning.' });
      return;
    }

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Known valid routes: ${JSON.stringify(knownRoutes)}\nRows to normalize:\n${JSON.stringify(rows)}`,
        config: {
          systemInstruction:
            'Normalize freight courier AWB import rows. Map city names or variations (e.g. "Chennai to Cochin", "MAA / COK", "Bangalore") to standard 3-letter airport route codes like MAA-COK, COK-MAA, MAA-BLR, BLR-MAA, MAA-HSR. Normalize dates to YYYY-MM-DD when possible. Never invent AWB numbers or weights.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                rowIndex: { type: Type.INTEGER },
                routeCode: { type: Type.STRING },
                dateIso: { type: Type.STRING },
                note: { type: Type.STRING },
              },
              required: ['rowIndex', 'routeCode', 'dateIso', 'note'],
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '[]').trim());
      res.json({ suggestions: parsed });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Row cleaning failed';
      res.status(502).json({ error: message });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Production build not found. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Aruna Billing server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
