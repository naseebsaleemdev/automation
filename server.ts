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

function formatErrorMessage(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('GEMINI_API_KEY')) {
    return { status: 500, message: msg };
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'API key permission error or invalid key. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Rate limit or quota reached. Please wait a moment and try again.',
    };
  }
  return { status: 500, message: msg || 'Skill execution failed.' };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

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
        `You are executing the "${slug}" skill inside the OneWave Skills Portal. Follow the skill instructions faithfully and produce complete, immediately usable, structured output.\n\n` +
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

      const stream = await ai.models.generateContentStream({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction,
        },
      });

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

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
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
      });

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
    console.log(`OneWave Skills Portal running on http://0.0.0.0:${port}`);
  });
}

startServer();
