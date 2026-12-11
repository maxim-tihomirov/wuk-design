import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { resolveLlmAdapter } from './adapter';
import {
  commitPathsOnBranch,
  ensureLocalBranch,
  findGitRoot,
  listLocalDesignBranches,
  localBranchExists,
  materializeBranchPaths,
  resolveDesignBranchStartPoint,
} from './git-branch';
import {
  resolveDefaultBaseBranch,
  resolveRemoteAdapter,
  type RemoteAdapter,
} from './remote';
import type {
  AgentEditRequest,
  AgentEditResult,
  AgentStateSnapshot,
  CreateMrRequest,
  CreateMrResult,
  DesignBranchInfo,
  DraftChange,
  LlmAdapter,
  NewBranchResult,
  SwitchBranchResult,
} from './types';

interface BranchMeta {
  pushed: boolean;
  mrUrl?: string;
}

interface SessionAgentState {
  branch: string | null;
  history: DraftChange[];
  branchMeta: Map<string, BranchMeta>;
}

/**
 * Single Design Agent (MVP): chat message → code edits in the preview worktree.
 *
 * - Creates a local design branch on the first edit (no push).
 * - Maintains draft change history for the active branch.
 * - Push + MR only via explicit Create MR (remote adapter).
 * - LLM via swappable adapter (default: deterministic mock).
 * - Preview refresh is HMR from preview-host's ng serve over the same files.
 */
export class DesignAgent {
  private readonly bySession = new Map<string, SessionAgentState>();
  private readonly adapter: LlmAdapter;
  private readonly remote: RemoteAdapter;

  constructor(
    adapter: LlmAdapter = resolveLlmAdapter(),
    remote: RemoteAdapter = resolveRemoteAdapter(),
  ) {
    this.adapter = adapter;
    this.remote = remote;
  }

  async getState(
    sessionId: string,
    worktreePath?: string,
  ): Promise<AgentStateSnapshot> {
    const state = this.bySession.get(sessionId);
    const branch = state?.branch ?? null;
    const history = this.historyForActive(state);
    const branches = await this.buildBranchList(state, worktreePath);
    return { branch, history, branches };
  }

  /** Sync snapshot when worktree listing is not needed. */
  getStateSync(sessionId: string): AgentStateSnapshot {
    const state = this.bySession.get(sessionId);
    const branch = state?.branch ?? null;
    const history = this.historyForActive(state);
    const branches: DesignBranchInfo[] =
      branch != null
        ? [
            {
              name: branch,
              active: true,
              draft: !(state?.branchMeta.get(branch)?.pushed ?? false),
              pushed: state?.branchMeta.get(branch)?.pushed ?? false,
              mrUrl: state?.branchMeta.get(branch)?.mrUrl,
            },
          ]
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
      const base = await resolveDefaultBaseBranch(repoRoot);
      const startPoint = await resolveDesignBranchStartPoint(repoRoot, base);
      const ensured = await ensureLocalBranch(repoRoot, branch, startPoint);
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
    // New commits after a prior MR mean the branch is draft again until next push.
    state.branchMeta.set(branch, { pushed: false });

    const reply = branchCreated
      ? `Created local branch \`${branch}\` (not pushed). ${summary}. Preview should refresh via HMR.`
      : `Updated \`${branch}\` (local draft). ${summary}. Preview should refresh via HMR.`;

    return {
      change,
      branch,
      branchCreated,
      history: this.historyForActive(state),
      reply,
    };
  }

  async switchBranch(opts: {
    sessionId: string;
    worktreePath: string;
    branch: string;
  }): Promise<SwitchBranchResult> {
    const branch = opts.branch?.trim();
    if (!branch) {
      throw new Error('branch is required');
    }
    if (!branch.startsWith('design/')) {
      throw new Error('Only design/* branches can be selected in the shell');
    }

    const worktreePath = resolve(opts.worktreePath);
    const repoRoot = findGitRoot(worktreePath);
    if (!repoRoot) {
      throw new Error('No git repository found for this session worktree');
    }
    if (!(await localBranchExists(repoRoot, branch))) {
      throw new Error(`Local branch not found: ${branch}`);
    }

    const materialized = await this.materializeWorktree(
      repoRoot,
      worktreePath,
      branch,
    );

    const state = this.ensureState(opts.sessionId);
    state.branch = branch;
    const agent = await this.getState(opts.sessionId, worktreePath);
    return {
      branch,
      agent,
      materialized,
      reply: materialized
        ? `Switched to \`${branch}\` and restored preview files from that tip. Create MR will push this branch.`
        : `Active design branch set to \`${branch}\`. Create MR will push this branch.`,
    };
  }

  /**
   * Create a fresh local design/* branch from the MR base and make it active.
   * Materializes the start-point into the worktree so the preview resets to base.
   */
  async createNewBranch(opts: {
    sessionId: string;
    worktreePath: string;
    name?: string;
  }): Promise<NewBranchResult> {
    const worktreePath = resolve(opts.worktreePath);
    const repoRoot = findGitRoot(worktreePath);
    if (!repoRoot) {
      throw new Error('No git repository found for this session worktree');
    }

    const base = await resolveDefaultBaseBranch(repoRoot);
    const startPoint = await resolveDesignBranchStartPoint(repoRoot, base);
    let branch = this.normalizeDesignBranchName(
      opts.name?.trim() || `draft-${Date.now().toString(36).slice(-5)}`,
    );
    if (await localBranchExists(repoRoot, branch)) {
      branch = `${branch}-${Date.now().toString(36).slice(-3)}`;
    }

    const ensured = await ensureLocalBranch(repoRoot, branch, startPoint);
    const materialized = await this.materializeWorktree(
      repoRoot,
      worktreePath,
      branch,
    );

    const state = this.ensureState(opts.sessionId);
    state.branch = branch;
    if (!state.branchMeta.has(branch)) {
      state.branchMeta.set(branch, { pushed: false });
    }

    const agent = await this.getState(opts.sessionId, worktreePath);
    return {
      branch,
      created: ensured.created,
      materialized,
      agent,
      reply: ensured.created
        ? `Created local branch \`${branch}\` from \`${startPoint}\` (not pushed). Chat edits will land here.`
        : `Active design branch set to \`${branch}\` (already existed locally).`,
    };
  }

  private async materializeWorktree(
    repoRoot: string,
    worktreePath: string,
    branch: string,
  ): Promise<boolean> {
    const rel = relative(repoRoot, worktreePath);
    if (!rel || rel.startsWith('..') || rel === '.') {
      // Refuse to rewrite the entire repo root; design apps live under a subpath.
      console.warn(
        `[design-agent] skip materialize for ${branch}: worktree is not a repo subpath`,
      );
      return false;
    }
    await materializeBranchPaths({
      repoRoot,
      branch,
      paths: [rel],
    });
    return true;
  }

  private normalizeDesignBranchName(raw: string): string {
    const trimmed = raw.trim().replace(/^refs\/heads\//, '');
    const withPrefix = trimmed.startsWith('design/')
      ? trimmed
      : `design/${trimmed}`;
    const slug = withPrefix
      .toLowerCase()
      .replace(/[^a-z0-9/._-]+/g, '-')
      .replace(/\/+/g, '/')
      .replace(/^-+|-+$/g, '');
    return slug.startsWith('design/') ? slug.slice(0, 80) : `design/${slug.slice(0, 72)}`;
  }

  async createMr(opts: {
    sessionId: string;
    worktreePath: string;
    request?: CreateMrRequest;
  }): Promise<CreateMrResult> {
    const worktreePath = resolve(opts.worktreePath);
    const state = this.ensureState(opts.sessionId);
    const branch = state.branch;
    if (!branch) {
      throw new Error(
        'No design branch yet — make a chat edit first, then Create MR.',
      );
    }

    const repoRoot = findGitRoot(worktreePath);
    if (!repoRoot) {
      throw new Error('No git repository found for this session worktree');
    }
    if (!(await localBranchExists(repoRoot, branch))) {
      throw new Error(
        `Local branch ${branch} is missing. Re-run a chat edit to recreate it.`,
      );
    }

    const base =
      opts.request?.base?.trim() ||
      (await resolveDefaultBaseBranch(repoRoot));
    const title =
      opts.request?.title?.trim() ||
      `Design: ${branch.replace(/^design\//, '')}`;
    const body =
      opts.request?.body?.trim() ||
      this.defaultMrBody(branch, this.historyForActive(state));

    const remoteResult = await this.remote.pushAndCreateMr({
      repoRoot,
      branch,
      base,
      title,
      body,
    });

    state.branchMeta.set(branch, {
      pushed: remoteResult.pushed,
      mrUrl: remoteResult.mrUrl,
    });

    const agent = await this.getState(opts.sessionId, worktreePath);
    let reply: string;
    if (remoteResult.pushed && remoteResult.note) {
      reply = `Pushed \`${branch}\` against \`${base}\`. ${remoteResult.note} ${remoteResult.mrUrl}`;
    } else if (remoteResult.pushed) {
      reply = `Pushed \`${branch}\` and opened MR against \`${base}\`: ${remoteResult.mrUrl}`;
    } else {
      reply = `Create MR via \`${remoteResult.adapterId}\` (no push): ${remoteResult.mrUrl}${
        remoteResult.note ? ` — ${remoteResult.note}` : ''
      }`;
    }

    return {
      branch,
      base: remoteResult.base,
      mrUrl: remoteResult.mrUrl,
      mrId: remoteResult.mrId,
      pushed: remoteResult.pushed,
      adapterId: remoteResult.adapterId,
      note: remoteResult.note,
      reply,
      agent,
    };
  }

  private defaultMrBody(branch: string, history: DraftChange[]): string {
    const lines = [
      '## WUK Design draft',
      '',
      `Branch: \`${branch}\``,
      '',
      'Opened by the shell **Create MR** button (push only immediately before MR; no in-service approval).',
      '',
    ];
    if (history.length) {
      lines.push('### Draft history', '');
      for (const change of history.slice(0, 12)) {
        lines.push(`- ${change.summary || change.message}`);
      }
      lines.push('');
    }
    return lines.join('\n');
  }

  private async buildBranchList(
    state: SessionAgentState | undefined,
    worktreePath?: string,
  ): Promise<DesignBranchInfo[]> {
    const names = new Set<string>();
    if (state?.branch) names.add(state.branch);
    for (const change of state?.history ?? []) {
      names.add(change.branch);
    }
    if (worktreePath) {
      const repoRoot = findGitRoot(resolve(worktreePath));
      if (repoRoot) {
        for (const name of await listLocalDesignBranches(repoRoot)) {
          names.add(name);
        }
      }
    }

    const active = state?.branch ?? null;
    const list = [...names].map((name) => {
      const meta = state?.branchMeta.get(name);
      const pushed = meta?.pushed ?? false;
      return {
        name,
        active: name === active,
        draft: !pushed,
        pushed,
        mrUrl: meta?.mrUrl,
      } satisfies DesignBranchInfo;
    });

    list.sort((a, b) => {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return list;
  }

  private historyForActive(state: SessionAgentState | undefined): DraftChange[] {
    if (!state?.branch) return [];
    return state.history.filter((h) => h.branch === state.branch);
  }

  private ensureState(sessionId: string): SessionAgentState {
    let state = this.bySession.get(sessionId);
    if (!state) {
      state = { branch: null, history: [], branchMeta: new Map() };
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
