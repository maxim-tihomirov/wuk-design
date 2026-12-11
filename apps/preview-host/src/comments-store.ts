import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AgentDomPath } from './agent/types';

/** Readonly DOM comment persisted for a design session / branch. */
export interface StoredComment {
  id: string;
  sessionId: string;
  /** Active design branch at add time; null before first edit. */
  branch: string | null;
  path: AgentDomPath;
  body: string;
  author?: string;
  createdAt: string;
}

export interface AddCommentInput {
  body: string;
  path: AgentDomPath;
  author?: string;
  branch?: string | null;
}

/**
 * Local JSON store for readonly comments (MVP).
 * Files live under `<workspace>/.wuk-design/comments/<sessionId>.json`.
 */
export class CommentsStore {
  private readonly dir: string;
  private readonly cache = new Map<string, StoredComment[]>();

  constructor(workspaceRoot: string) {
    this.dir = path.join(workspaceRoot, '.wuk-design', 'comments');
  }

  async list(
    sessionId: string,
    branch: string | null = null,
  ): Promise<StoredComment[]> {
    const all = await this.load(sessionId);
    return all.filter((c) => c.branch === branch);
  }

  async listAll(sessionId: string): Promise<StoredComment[]> {
    return this.load(sessionId);
  }

  async add(
    sessionId: string,
    input: AddCommentInput,
  ): Promise<StoredComment> {
    const body = input.body?.trim();
    if (!body) {
      throw new Error('body is required');
    }
    if (!input.path?.cssPath?.trim()) {
      throw new Error('path.cssPath is required');
    }

    const all = await this.load(sessionId);
    const comment: StoredComment = {
      id: randomUUID(),
      sessionId,
      branch: input.branch ?? null,
      path: {
        cssPath: input.path.cssPath.trim(),
        xpath: input.path.xpath,
        tagName: input.path.tagName,
        textSnippet: input.path.textSnippet,
      },
      body,
      author: input.author?.trim() || undefined,
      createdAt: new Date().toISOString(),
    };
    all.push(comment);
    await this.save(sessionId, all);
    return comment;
  }

  /**
   * When the first design branch is created, attach session-scoped
   * (branch=null) comments to that branch so markers stay visible.
   */
  async migrateSessionCommentsToBranch(
    sessionId: string,
    branch: string,
  ): Promise<StoredComment[]> {
    const all = await this.load(sessionId);
    let changed = false;
    for (const c of all) {
      if (c.branch === null) {
        c.branch = branch;
        changed = true;
      }
    }
    if (changed) {
      await this.save(sessionId, all);
    }
    return all.filter((c) => c.branch === branch);
  }

  private fileFor(sessionId: string): string {
    const safe = sessionId.replace(/[^a-zA-Z0-9_-]/g, '_');
    return path.join(this.dir, `${safe}.json`);
  }

  private async load(sessionId: string): Promise<StoredComment[]> {
    const cached = this.cache.get(sessionId);
    if (cached) return [...cached];

    try {
      const raw = await readFile(this.fileFor(sessionId), 'utf8');
      const parsed = JSON.parse(raw) as { comments?: StoredComment[] };
      const list = Array.isArray(parsed.comments) ? parsed.comments : [];
      this.cache.set(sessionId, list);
      return [...list];
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== 'ENOENT') {
        console.warn(
          `[comments-store] failed to read ${sessionId}:`,
          err instanceof Error ? err.message : err,
        );
      }
      this.cache.set(sessionId, []);
      return [];
    }
  }

  private async save(
    sessionId: string,
    comments: StoredComment[],
  ): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    this.cache.set(sessionId, [...comments]);
    await writeFile(
      this.fileFor(sessionId),
      JSON.stringify({ comments }, null, 2),
      'utf8',
    );
  }
}
