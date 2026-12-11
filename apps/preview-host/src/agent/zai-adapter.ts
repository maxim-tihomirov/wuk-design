import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type {
  EditContext,
  LlmAdapter,
  ProposedFileEdit,
} from './types';

const DEFAULT_BASE_URL = 'https://api.z.ai/api/paas/v4/';
const DEFAULT_MODEL = 'glm-5.4';
const MAX_CONTEXT_FILES = 24;
const MAX_FILE_BYTES = 48_000;
const MAX_TOTAL_BYTES = 180_000;

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.html',
  '.css',
  '.scss',
  '.sass',
  '.less',
  '.json',
  '.md',
  '.svg',
]);

export interface ZaiAdapterOptions {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  /** Injected fetch for tests. */
  fetchImpl?: typeof fetch;
}

/**
 * OpenAI-compatible LLM adapter backed by z.ai chat completions.
 *
 * Env (resolved by {@link resolveZaiConfig}):
 * - `ZAI_API_KEY` or `WUK_DESIGN_ZAI_API_KEY` (required)
 * - `WUK_DESIGN_ZAI_BASE_URL` / `ZAI_BASE_URL` (default paas v4)
 * - `WUK_DESIGN_ZAI_MODEL` (default `glm-5.4`)
 */
export function createZaiAdapter(opts: ZaiAdapterOptions): LlmAdapter {
  const baseUrl = normalizeBaseUrl(opts.baseUrl ?? DEFAULT_BASE_URL);
  const model = opts.model?.trim() || DEFAULT_MODEL;
  const fetchImpl = opts.fetchImpl ?? fetch;

  return {
    id: 'zai',
    async proposeEdits(ctx: EditContext): Promise<ProposedFileEdit[]> {
      const files = collectWorktreeFiles(ctx);
      if (files.length === 0) {
        throw new Error(
          'z.ai adapter found no readable source/style files under the worktree roots',
        );
      }

      const system = buildSystemPrompt();
      const user = buildUserPrompt(ctx, files);

      const response = await fetchImpl(`${baseUrl}chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${opts.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
      });

      if (!response.ok) {
        const detail = await safeReadBody(response);
        throw new Error(
          `z.ai chat/completions failed (${response.status}): ${detail}`,
        );
      }

      const payload = (await response.json()) as ChatCompletionResponse;
      const content = payload.choices?.[0]?.message?.content;
      if (!content?.trim()) {
        throw new Error('z.ai returned an empty completion');
      }

      return parseProposedEdits(content, ctx.worktreePath);
    },
  };
}

export interface ZaiResolvedConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
}

/** Read z.ai settings from env. Returns null when no API key is present. */
export function resolveZaiConfig(
  env: NodeJS.ProcessEnv = process.env,
): ZaiResolvedConfig | null {
  const apiKey =
    env['ZAI_API_KEY']?.trim() ||
    env['WUK_DESIGN_ZAI_API_KEY']?.trim() ||
    '';
  if (!apiKey) return null;

  return {
    apiKey,
    baseUrl: normalizeBaseUrl(
      env['WUK_DESIGN_ZAI_BASE_URL']?.trim() ||
        env['ZAI_BASE_URL']?.trim() ||
        DEFAULT_BASE_URL,
    ),
    model:
      env['WUK_DESIGN_ZAI_MODEL']?.trim() ||
      env['ZAI_MODEL']?.trim() ||
      DEFAULT_MODEL,
  };
}

function normalizeBaseUrl(url: string): string {
  return url.endsWith('/') ? url : `${url}/`;
}

function buildSystemPrompt(): string {
  return [
    'You are the WUK Design Agent. Edit the target application source so the live preview matches the designer request.',
    'Return ONLY a JSON object of the form:',
    '{"edits":[{"path":"relative/path.from.worktree","content":"full file contents after edit","summary":"short description"}]}',
    'Rules:',
    '- path must be relative to the app worktree root and must already exist in the provided files (unless creating a clearly needed sibling asset).',
    '- content must be the COMPLETE file after your edit (not a diff).',
    '- Prefer the smallest change that satisfies the request.',
    '- When a DOM selection is provided, target that element / related template/style/component.',
    '- Do not invent secrets, API keys, or unrelated refactors.',
    '- Keep TypeScript/HTML/CSS valid for an Angular app when that is the context.',
  ].join('\n');
}

function buildUserPrompt(
  ctx: EditContext,
  files: Array<{ path: string; content: string }>,
): string {
  const parts: string[] = [];
  parts.push('## Designer message');
  parts.push(ctx.message.trim());
  parts.push('');

  if (ctx.selected?.path) {
    parts.push('## Selected DOM context');
    parts.push(`- cssPath: ${ctx.selected.path.cssPath}`);
    if (ctx.selected.path.tagName) {
      parts.push(`- tagName: ${ctx.selected.path.tagName}`);
    }
    if (ctx.selected.path.textSnippet) {
      parts.push(`- textSnippet: ${ctx.selected.path.textSnippet}`);
    }
    if (ctx.selected.path.xpath) {
      parts.push(`- xpath: ${ctx.selected.path.xpath}`);
    }
    parts.push('');
  } else {
    parts.push('## Selected DOM context');
    parts.push('(none)');
    parts.push('');
  }

  parts.push('## Worktree files (path → contents)');
  for (const file of files) {
    parts.push(`### ${file.path}`);
    parts.push('```');
    parts.push(file.content);
    parts.push('```');
    parts.push('');
  }

  parts.push(
    'Respond with JSON only: {"edits":[{"path","content","summary"}]}',
  );
  return parts.join('\n');
}

function collectWorktreeFiles(
  ctx: EditContext,
): Array<{ path: string; content: string }> {
  const roots = uniqueRoots([
    ...ctx.sourceRoots,
    ...ctx.styleRoots,
    'src',
  ]);
  const out: Array<{ path: string; content: string }> = [];
  let total = 0;

  for (const root of roots) {
    const absRoot = resolve(ctx.worktreePath, root);
    if (!existsSync(absRoot)) continue;
    walkFiles(absRoot, (absFile) => {
      if (out.length >= MAX_CONTEXT_FILES || total >= MAX_TOTAL_BYTES) {
        return false;
      }
      const rel = relative(ctx.worktreePath, absFile).replace(/\\/g, '/');
      if (!rel || rel.startsWith('..')) return true;
      const ext = extnameLower(rel);
      if (!TEXT_EXTENSIONS.has(ext)) return true;
      try {
        const st = statSync(absFile);
        if (!st.isFile() || st.size > MAX_FILE_BYTES) return true;
        const content = readFileSync(absFile, 'utf8');
        if (total + content.length > MAX_TOTAL_BYTES) return false;
        out.push({ path: rel, content });
        total += content.length;
      } catch {
        // skip unreadable files
      }
      return true;
    });
  }

  // Prefer files matching the selected css path / id when present.
  const selectedHint = ctx.selected?.path.cssPath?.toLowerCase() ?? '';
  if (selectedHint) {
    out.sort((a, b) => {
      const as = scorePath(a.path, selectedHint);
      const bs = scorePath(b.path, selectedHint);
      return bs - as;
    });
  }

  return out;
}

function scorePath(path: string, hint: string): number {
  const lower = path.toLowerCase();
  let score = 0;
  if (/app\.(ts|html|css)$/.test(lower)) score += 2;
  if (hint.includes('headline') && /app\.(ts|html)/.test(lower)) score += 3;
  if (hint.includes('btn') && /\.css$/.test(lower)) score += 3;
  if (hint.includes('button') && /\.css$/.test(lower)) score += 2;
  return score;
}

/** Depth-first walk; stops when `visit` returns false. */
function walkFiles(
  dir: string,
  visit: (absFile: string) => boolean,
): boolean {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return true;
  }
  for (const name of entries) {
    if (name === 'node_modules' || name === 'dist' || name === '.git') {
      continue;
    }
    const abs = join(dir, name);
    let st;
    try {
      st = statSync(abs);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      if (!walkFiles(abs, visit)) return false;
    } else if (st.isFile()) {
      if (!visit(abs)) return false;
    }
  }
  return true;
}

function uniqueRoots(roots: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const root of roots) {
    const normalized = root.replace(/\\/g, '/').replace(/\/+$/, '') || '.';
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

function extnameLower(path: string): string {
  const i = path.lastIndexOf('.');
  if (i < 0) return '';
  return path.slice(i).toLowerCase();
}

interface ChatCompletionResponse {
  choices?: Array<{
    message?: { content?: string | null };
  }>;
}

function parseProposedEdits(
  content: string,
  worktreePath: string,
): ProposedFileEdit[] {
  const jsonText = extractJsonObject(content);
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(
      `z.ai returned non-JSON edits: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const editsRaw = (parsed as { edits?: unknown }).edits;
  if (!Array.isArray(editsRaw) || editsRaw.length === 0) {
    throw new Error('z.ai JSON must include a non-empty "edits" array');
  }

  const edits: ProposedFileEdit[] = [];
  for (const item of editsRaw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const path = typeof rec.path === 'string' ? rec.path.trim() : '';
    const fileContent =
      typeof rec.content === 'string' ? rec.content : null;
    const summary =
      typeof rec.summary === 'string' && rec.summary.trim()
        ? rec.summary.trim()
        : `Update ${path}`;
    if (!path || fileContent == null) {
      throw new Error(
        'Each z.ai edit requires string "path" and "content" fields',
      );
    }
    if (path.startsWith('/') || path.includes('..')) {
      throw new Error(`Refusing unsafe edit path from z.ai: ${path}`);
    }
    const absolute = resolve(worktreePath, path);
    if (!absolute.startsWith(resolve(worktreePath))) {
      throw new Error(`Refusing edit outside worktree: ${path}`);
    }
    edits.push({ path: path.replace(/\\/g, '/'), content: fileContent, summary });
  }

  if (edits.length === 0) {
    throw new Error('z.ai produced no valid file edits');
  }
  return edits;
}

function extractJsonObject(content: string): string {
  const trimmed = content.trim();
  if (trimmed.startsWith('{')) return trimmed;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return trimmed.slice(start, end + 1);
  }
  return trimmed;
}

async function safeReadBody(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return text.slice(0, 500) || response.statusText;
  } catch {
    return response.statusText;
  }
}
