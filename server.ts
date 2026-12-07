import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface CatalogSkill {
  slug: string;
  name: string;
  description: string;
  category: string;
}

interface CatalogFile {
  skills: CatalogSkill[];
}

const catalogPath = path.resolve(__dirname, 'src/data/skills-catalog.json');
const catalogData = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as CatalogFile;
const validSlugs = new Set(catalogData.skills.map((s) => s.slug));

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Please check Settings > Secrets.');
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

function loadSkillPrompt(slug: string): string {
  if (!validSlugs.has(slug)) {
    throw new Error(`Unknown skill: ${slug}`);
  }
  const mdPath = path.resolve(__dirname, 'public/skills', `${slug}.md`);
  const raw = fs.readFileSync(mdPath, 'utf8');
  const match = raw.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?([\s\S]*)$/);
  return match ? match[1].trim() : raw.trim();
}

function extractReadableMessage(rawMsg: string): string {
  try {
    const outer = JSON.parse(rawMsg) as { error?: { message?: string; code?: number } };
    if (outer?.error?.message) {
      try {
        const inner = JSON.parse(outer.error.message) as { error?: { message?: string } };
        if (inner?.error?.message) return inner.error.message;
      } catch {
        return outer.error.message;
      }
    }
  } catch {
    // Not JSON, fall through
  }
  return rawMsg;
}

function formatErrorMessage(err: unknown): { status: number; message: string; transient: boolean } {
  const raw = err instanceof Error ? err.message : String(err);
  const readable = extractReadableMessage(raw);

  if (raw.includes('GEMINI_API_KEY')) {
    return { status: 500, message: readable, transient: false };
  }
  if (raw.includes('403') || raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'API key permission error or invalid key. Please verify GEMINI_API_KEY in Settings > Secrets.',
      transient: false,
    };
  }
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Rate limit or quota reached. Please wait a moment and try again.',
      transient: false,
    };
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
    return {
      status: 503,
      message: 'The model is temporarily experiencing high demand. Please try again in a few seconds.',
      transient: true,
    };
  }
  return { status: 500, message: readable || 'Skill execution failed.', transient: false };
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const { transient } = formatErrorMessage(err);
      if (!transient || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = 700 * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}

async function runWithModelFallback<T>(
  fn: (model: string) => Promise<T>
): Promise<T> {
  const models = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  let lastErr: unknown;
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    try {
      return await withRetry(() => fn(model), i === 0 ? 2 : 2);
    } catch (err) {
      lastErr = err;
      const { transient } = formatErrorMessage(err);
      if (!transient || i === models.length - 1) {
        throw err;
      }
    }
  }
  throw lastErr;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, skills: validSlugs.size });
  });

  // Stream execution of any repository skill with optional multi-turn history and attached context
  app.post('/api/skills/run', async (req, res) => {
    const body = req.body as {
      slug?: string;
      messages?: Array<{ role: 'user' | 'model'; text: string }>;
      attachedFiles?: Array<{ name: string; content: string }>;
    };

    const slug = typeof body.slug === 'string' ? body.slug.trim() : '';
    if (!slug || !validSlugs.has(slug)) {
      res.status(400).json({ error: 'Invalid or unknown skill slug.' });
      return;
    }

    const messages = Array.isArray(body.messages) ? body.messages : [];
    if (messages.length === 0) {
      res.status(400).json({ error: 'Please provide a prompt or task for this skill.' });
      return;
    }

    const attachedFiles = Array.isArray(body.attachedFiles) ? body.attachedFiles : [];
    let systemInstruction: string;
    try {
      const skillBody = loadSkillPrompt(slug);
      const attachmentNote =
        attachedFiles.length > 0
          ? `\n\nThe user has attached ${attachedFiles.length} file(s) for context. Analyze them carefully when executing this skill.`
          : '';
      systemInstruction =
        `You are executing the "${slug}" skill inside Agent Skills Studio. Follow the skill instructions faithfully and produce complete, immediately usable, structured output.\n\n` +
        `--- SKILL SPECIFICATION (${slug}/SKILL.md) ---\n${skillBody}${attachmentNote}`;
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      res.status(status).json({ error: message });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');

    try {
      const ai = getAiClient();
      const contents = messages.map((m, idx) => {
        let text = m.text;
        if (idx === 0 && m.role === 'user' && attachedFiles.length > 0) {
          const filesBlock = attachedFiles
            .map((f) => `\n\n--- ATTACHED FILE: ${f.name} ---\n${f.content.slice(0, 40000)}`)
            .join('');
          text = `${text}${filesBlock}`;
        }
        return {
          role: m.role === 'model' ? 'model' : 'user',
          parts: [{ text }],
        };
      });

      const stream = await runWithModelFallback((model) =>
        ai.models.generateContentStream({
          model,
          contents,
          config: {
            systemInstruction,
          },
        })
      );

      for await (const chunk of stream) {
        const chunkText = chunk.text;
        if (chunkText) {
          res.write(`data: ${JSON.stringify({ text: chunkText })}\n\n`);
        }
      }
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (err) {
      const { message } = formatErrorMessage(err);
      res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
      res.end();
    }
  });

  // Recommend top matching skills from the 230-skill catalog for a user's plain-language goal
  app.post('/api/skills/recommend', async (req, res) => {
    const body = req.body as { goal?: string };
    const goal = typeof body.goal === 'string' ? body.goal.trim() : '';
    if (!goal) {
      res.status(400).json({ error: 'Please describe the task you want to accomplish.' });
      return;
    }

    try {
      const ai = getAiClient();
      const compactCatalog = catalogData.skills
        .map((s) => `${s.slug} (${s.category}): ${s.description}`)
        .join('\n');

      const response = await runWithModelFallback((model) =>
        ai.models.generateContent({
          model,
          contents: `User Goal:\n${goal}\n\nAvailable Skills:\n${compactCatalog}`,
          config: {
            systemInstruction:
              'You are Scout. Select the 4 best matching skills from the provided Available Skills list for the user goal. Only return slugs that exist verbatim in the list, and explain concisely why each fits.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                recommendations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      slug: { type: Type.STRING },
                      reason: { type: Type.STRING },
                    },
                    required: ['slug', 'reason'],
                  },
                },
              },
              required: ['recommendations'],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{"recommendations":[]}').trim()) as {
        recommendations: Array<{ slug: string; reason: string }>;
      };
      const filtered = (parsed.recommendations || []).filter((r) => validSlugs.has(r.slug)).slice(0, 5);
      res.json({ recommendations: filtered });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Agent Skills Studio running on http://0.0.0.0:${port}`);
  });
}

startServer();
