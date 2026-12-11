import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { resolveLlmAdapter } from './adapter';
import {
  commitPathsOnBranch,
  ensureLocalBranch,
  findGitRoot,
} from './git-branch';
import type {
  AgentEditRequest,
  AgentEditResult,
  AgentStateSnapshot,
  DraftChange,
  LlmAdapter,
} from './types';

interface SessionAgentState {
  branch: string | null;
  history: DraftChange[];
}

/**
 * Single Design Agent (MVP): chat message → code edits in the preview worktree.
 *
 * - Creates a local design branch on the first edit (no push).
 * - Maintains draft change history for the active branch.
 * - LLM via swappable adapter (default: deterministic mock).
 * - Preview refresh is HMR from preview-host's ng serve over the same files.
 */
export class DesignAgent {
  private readonly bySession = new Map<string, SessionAgentState>();
  private readonly adapter: LlmAdapter;

  constructor(adapter: LlmAdapter = resolveLlmAdapter()) {
    this.adapter = adapter;
  }

  getState(sessionId: string): AgentStateSnapshot {
    const state = this.bySession.get(sessionId);
    const branch = state?.branch ?? null;
    const history = state?.history ?? [];
    const branches =
      branch != null
        ? [{ name: branch, active: true, draft: true }]
        : [];
    return { branch, history, branches };
  }

  async edit(opts: {
    sessionId: string;
    worktreePath: string;
    sourceRoots?: string[];
    styleRoots?: string[];
    request: AgentEditRequest;
  }): Promise<AgentEditResult> {
    const message = opts.request.message?.trim();
    if (!message) {
      throw new Error('message is required');
    }

    const worktreePath = resolve(opts.worktreePath);
    const state = this.ensureState(opts.sessionId);

    let branchCreated = false;
    if (!state.branch) {
      state.branch = this.suggestBranchName(message);
      branchCreated = true;
    }
    const branch = state.branch;

    const proposals = await this.adapter.proposeEdits({
      message,
      selected: opts.request.selected ?? null,
      worktreePath,
      sourceRoots: opts.sourceRoots ?? ['src'],
      styleRoots: opts.styleRoots ?? ['src'],
    });

    if (proposals.length === 0) {
      throw new Error('Adapter proposed no file edits');
    }

    for (const edit of proposals) {
      const absolute = resolve(worktreePath, edit.path);
      if (!absolute.startsWith(worktreePath)) {
        throw new Error(`Refusing to write outside worktree: ${edit.path}`);
      }
      mkdirSync(dirname(absolute), { recursive: true });
      writeFileSync(absolute, edit.content, 'utf8');
    }

    const repoRoot = findGitRoot(worktreePath);
    let commitSha: string | undefined;
    if (repoRoot) {
      const ensured = await ensureLocalBranch(repoRoot, branch);
      branchCreated = branchCreated || ensured.created;
      const relPaths = proposals.map((p) =>
        relative(repoRoot, resolve(worktreePath, p.path)),
      );
      commitSha = await commitPathsOnBranch({
        repoRoot,
        branch,
        paths: relPaths,
        message: `design: ${message.slice(0, 72)}`,
      });
    } else {
      console.warn(
        `[design-agent] no git root above ${worktreePath}; skipping local branch/commit`,
      );
    }

    const summary = proposals.map((p) => p.summary).join('; ');
    const change: DraftChange = {
      id: randomUUID(),
      branch,
      message,
      summary,
      files: proposals.map((p) => ({ path: p.path, summary: p.summary })),
      selectedPath: opts.request.selected?.path.cssPath,
      commitSha,
      createdAt: new Date().toISOString(),
      adapterId: this.adapter.id,
    };
    state.history = [change, ...state.history];

    const reply = branchCreated
      ? `Created local branch \`${branch}\` (not pushed). ${summary}. Preview should refresh via HMR.`
      : `Updated \`${branch}\` (local draft). ${summary}. Preview should refresh via HMR.`;

    return {
      change,
      branch,
      branchCreated,
      history: state.history,
      reply,
    };
  }

  private ensureState(sessionId: string): SessionAgentState {
    let state = this.bySession.get(sessionId);
    if (!state) {
      state = { branch: null, history: [] };
      this.bySession.set(sessionId, state);
    }
    return state;
  }

  private suggestBranchName(message: string): string {
    const slug = message
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36);
    const stamp = Date.now().toString(36).slice(-4);
    return `design/${slug || 'edit'}-${stamp}`;
  }
}
