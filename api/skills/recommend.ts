import type { IncomingMessage, ServerResponse } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface VercelRequest extends IncomingMessage {
  body?: unknown;
}

interface CatalogSkill {
  slug: string;
  description: string;
  category: string;
}

function resolveProjectFile(...segments: string[]): string {
  const fromCwd = path.resolve(process.cwd(), ...segments);
  if (fs.existsSync(fromCwd)) return fromCwd;
  return path.resolve(__dirname, '../..', ...segments);
}

let cachedSkills: CatalogSkill[] | null = null;
function getCatalogSkills(): CatalogSkill[] {
  if (cachedSkills) return cachedSkills;
  const pubPath = resolveProjectFile('public/skills/_catalog.json');
  const catalogPath = fs.existsSync(pubPath)
    ? pubPath
    : resolveProjectFile('src/data/skills-catalog.json');
  const data = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as {
    skills: CatalogSkill[];
  };
  cachedSkills = data.skills;
  return cachedSkills;
}

function extractReadableMessage(rawMsg: string): string {
  try {
    const outer = JSON.parse(rawMsg) as { error?: { message?: string } };
    if (outer?.error?.message) {
      try {
        const inner = JSON.parse(outer.error.message) as { error?: { message?: string } };
        if (inner?.error?.message) return inner.error.message;
      } catch {
        return outer.error.message;
      }
    }
  } catch {
    // Not JSON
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
      message: 'API key permission error or invalid key. Please verify GEMINI_API_KEY in Environment Variables / Secrets.',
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
  return { status: 500, message: readable || 'Skill recommendation failed.', transient: false };
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const { transient } = formatErrorMessage(err);
      if (!transient || attempt === maxAttempts) throw err;
      await new Promise((resolve) => setTimeout(resolve, 700 * Math.pow(2, attempt - 1)));
    }
  }
  throw lastErr;
}

async function readJsonBody(req: VercelRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string') {
    return JSON.parse(req.body || '{}') as Record<string, unknown>;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export default async function handler(req: VercelRequest, res: ServerResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  let body: { goal?: string };
  try {
    body = (await readJsonBody(req)) as typeof body;
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON request body.' });
    return;
  }

  const goal = typeof body.goal === 'string' ? body.goal.trim() : '';
  if (!goal) {
    sendJson(res, 400, { error: 'Please describe the task you want to accomplish.' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    sendJson(res, 500, {
      error: 'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY in Vercel Environment Variables or Settings > Secrets.',
    });
    return;
  }

  try {
    const skills = getCatalogSkills();
    const validSlugs = new Set(skills.map((s) => s.slug));
    const compactCatalog = skills
      .map((s) => `${s.slug} (${s.category}): ${s.description}`)
      .join('\n');

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const models = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
    let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
    let lastErr: unknown;

    for (let i = 0; i < models.length; i++) {
      try {
        response = await withRetry(
          () =>
            ai.models.generateContent({
              model: models[i],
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
            }),
          i === 0 ? 2 : 1
        );
        break;
      } catch (err) {
        lastErr = err;
        const { transient } = formatErrorMessage(err);
        if (!transient || i === models.length - 1) throw err;
      }
    }

    if (!response) throw lastErr;

    const parsed = JSON.parse((response.text ?? '{"recommendations":[]}').trim()) as {
      recommendations: Array<{ slug: string; reason: string }>;
    };
    const filtered = (parsed.recommendations || [])
      .filter((r) => validSlugs.has(r.slug))
      .slice(0, 5);
    sendJson(res, 200, { recommendations: filtered });
  } catch (err) {
    const { status, message } = formatErrorMessage(err);
    sendJson(res, status, { error: message });
  }
}
