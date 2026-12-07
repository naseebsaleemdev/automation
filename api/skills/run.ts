import type { IncomingMessage, ServerResponse } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface VercelRequest extends IncomingMessage {
  body?: unknown;
}

function resolveProjectFile(...segments: string[]): string {
  const fromCwd = path.resolve(process.cwd(), ...segments);
  if (fs.existsSync(fromCwd)) return fromCwd;
  return path.resolve(__dirname, '../..', ...segments);
}

let cachedSlugs: Set<string> | null = null;
function getValidSlugs(): Set<string> {
  if (cachedSlugs) return cachedSlugs;
  const pubPath = resolveProjectFile('public/skills/_catalog.json');
  const catalogPath = fs.existsSync(pubPath)
    ? pubPath
    : resolveProjectFile('src/data/skills-catalog.json');
  const data = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as {
    skills: Array<{ slug: string }>;
  };
  cachedSlugs = new Set(data.skills.map((s) => s.slug));
  return cachedSlugs;
}

function loadSkillPrompt(slug: string): string {
  const mdPath = resolveProjectFile('public/skills', `${slug}.md`);
  const raw = fs.readFileSync(mdPath, 'utf8');
  const match = raw.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?([\s\S]*)$/);
  return match ? match[1].trim() : raw.trim();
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
  return { status: 500, message: readable || 'Skill execution failed.', transient: false };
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

  let body: {
    slug?: string;
    messages?: Array<{ role: 'user' | 'model'; text: string }>;
    attachedFiles?: Array<{ name: string; content: string }>;
  };

  try {
    body = (await readJsonBody(req)) as typeof body;
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON request body.' });
    return;
  }

  const validSlugs = getValidSlugs();
  const slug = typeof body.slug === 'string' ? body.slug.trim() : '';
  if (!slug || !validSlugs.has(slug)) {
    sendJson(res, 400, { error: 'Invalid or unknown skill slug.' });
    return;
  }

  const messages = Array.isArray(body.messages) ? body.messages : [];
  if (messages.length === 0) {
    sendJson(res, 400, { error: 'Please provide a prompt or task for this skill.' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    sendJson(res, 500, {
      error: 'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY in Vercel Environment Variables or Settings > Secrets.',
    });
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
    sendJson(res, status, { error: message });
    return;
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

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

    const models = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
    let stream: Awaited<ReturnType<typeof ai.models.generateContentStream>> | null = null;
    let lastErr: unknown;

    for (let i = 0; i < models.length; i++) {
      try {
        stream = await withRetry(
          () =>
            ai.models.generateContentStream({
              model: models[i],
              contents,
              config: { systemInstruction },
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

    if (!stream) throw lastErr;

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
}
