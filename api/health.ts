import type { IncomingMessage, ServerResponse } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default function handler(_req: IncomingMessage, res: ServerResponse) {
  const catalogPath = fs.existsSync(path.resolve(process.cwd(), 'public/skills/_catalog.json'))
    ? path.resolve(process.cwd(), 'public/skills/_catalog.json')
    : fs.existsSync(path.resolve(process.cwd(), 'src/data/skills-catalog.json'))
      ? path.resolve(process.cwd(), 'src/data/skills-catalog.json')
      : path.resolve(__dirname, '..', 'public/skills/_catalog.json');

  let skillsCount = 0;
  try {
    const raw = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as { skills?: unknown[] };
    skillsCount = Array.isArray(raw.skills) ? raw.skills.length : 0;
  } catch {
    skillsCount = 0;
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(
    JSON.stringify({
      ok: true,
      skills: skillsCount,
      hasApiKey: Boolean(process.env.GEMINI_API_KEY),
    })
  );
}
