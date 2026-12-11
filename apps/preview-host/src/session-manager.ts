import { randomUUID } from 'node:crypto';
import { DesignAgent } from './agent/design-agent';
import type {
  AgentEditRequest,
  AgentEditResult,
  AgentStateSnapshot,
  CreateMrRequest,
  CreateMrResult,
  NewBranchResult,
  SwitchBranchResult,
} from './agent/types';
import {
  CommentsStore,
  type AddCommentInput,
  type StoredComment,
} from './comments-store';
import {
  applyPortToCommand,
  loadDesignConfig,
} from './design-config';
import {
  findWorkspaceRoot,
  resolveAppPath,
  resolveServeCwd,
} from './paths';
import { findFreePort, startServeProcess, type ManagedServe } from './serve-process';
import type { CreateSessionRequest, PreviewSession } from './types';

interface InternalSession {
  record: PreviewSession;
  serve?: ManagedServe;
}

/**
 * Owns preview sessions: local app path + ng serve / Nx serve lifecycle.
 *
 * Locked architecture (mvp-spec §8):
 * - This service hosts `ng serve` with HMR — not the Design Agent.
 * - The agent only edits files in the worktree; HMR updates the preview.
 *
 * Current scope: local / in-repo paths (e.g. local://demo-app).
 * Remote clone + git worktree orchestration remains a follow-up.
 */
export class SessionManager {
  private readonly sessions = new Map<string, InternalSession>();
  /** Deduplicate concurrent creates for the same app path (Nx locks one serve). */
  private readonly inflightByApp = new Map<string, Promise<PreviewSession>>();
  private readonly workspaceRoot: string;
  /** One Design Agent for all sessions (MVP: single agent, not a second peer). */
  readonly designAgent = new DesignAgent();
  /** Readonly DOM comments keyed by session + design branch (local JSON). */
  readonly commentsStore: CommentsStore;

  constructor(workspaceRoot = findWorkspaceRoot()) {
    this.workspaceRoot = workspaceRoot;
    this.commentsStore = new CommentsStore(workspaceRoot);
  }

  list(): PreviewSession[] {
    return [...this.sessions.values()].map((s) => s.record);
  }

  get(id: string): PreviewSession | undefined {
    return this.sessions.get(id)?.record;
  }

  getAgentState(sessionId: string): AgentStateSnapshot | null {
    if (!this.sessions.has(sessionId)) return null;
    return this.designAgent.getStateSync(sessionId);
  }

  async getAgentStateAsync(
    sessionId: string,
  ): Promise<AgentStateSnapshot | null> {
    const internal = this.sessions.get(sessionId);
    if (!internal) return null;
    return this.designAgent.getState(
      sessionId,
      internal.record.worktreePath,
    );
  }

  async runAgentEdit(
    sessionId: string,
    request: AgentEditRequest,
  ): Promise<AgentEditResult> {
    const internal = this.requireRunning(sessionId);
    const previousBranch = internal.record.branch ?? null;
    const result = await this.designAgent.edit({
      sessionId,
      worktreePath: internal.record.worktreePath!,
      sourceRoots: internal.record.agent?.sourceRoots,
      styleRoots: internal.record.agent?.styleRoots,
      request,
    });
    internal.record.branch = result.branch;
    if (result.branchCreated && result.branch && previousBranch === null) {
      await this.commentsStore.migrateSessionCommentsToBranch(
        sessionId,
        result.branch,
      );
    }
    return result;
  }

  async listComments(sessionId: string): Promise<StoredComment[]> {
    const internal = this.sessions.get(sessionId);
    if (!internal) {
      throw new Error('session not found');
    }
    const branch = internal.record.branch ?? null;
    return this.commentsStore.list(sessionId, branch);
  }

  async addComment(
    sessionId: string,
    input: Omit<AddCommentInput, 'branch'>,
  ): Promise<StoredComment> {
    const internal = this.sessions.get(sessionId);
    if (!internal) {
      throw new Error('session not found');
    }
    return this.commentsStore.add(sessionId, {
      ...input,
      branch: internal.record.branch ?? null,
    });
  }

  async switchAgentBranch(
    sessionId: string,
    branch: string,
  ): Promise<SwitchBranchResult> {
    const internal = this.requireRunning(sessionId);
    const result = await this.designAgent.switchBranch({
      sessionId,
      worktreePath: internal.record.worktreePath!,
      branch,
    });
    internal.record.branch = result.branch;
    return result;
  }

  async createNewDesignBranch(
    sessionId: string,
    name?: string,
  ): Promise<NewBranchResult> {
    const internal = this.requireRunning(sessionId);
    const result = await this.designAgent.createNewBranch({
      sessionId,
      worktreePath: internal.record.worktreePath!,
      name,
    });
    internal.record.branch = result.branch;
    return result;
  }

  async createMergeRequest(
    sessionId: string,
    request: CreateMrRequest = {},
  ): Promise<CreateMrResult> {
    const internal = this.requireRunning(sessionId);
    const result = await this.designAgent.createMr({
      sessionId,
      worktreePath: internal.record.worktreePath!,
      request,
    });
    internal.record.branch = result.branch;
    return result;
  }

  private requireRunning(sessionId: string): InternalSession {
    const internal = this.sessions.get(sessionId);
    if (!internal) {
      throw new Error('session not found');
    }
    if (internal.record.status !== 'running' || !internal.record.worktreePath) {
      throw new Error('session is not running with a worktree');
    }
    return internal;
  }

  async create(req: CreateSessionRequest): Promise<PreviewSession> {
    const appPath = resolveAppPath(req.repo, this.workspaceRoot);

    const existing = this.findReusable(appPath);
    if (existing) return existing;

    const inflight = this.inflightByApp.get(appPath);
    if (inflight) return inflight;

    const createPromise = this.createFresh(req, appPath).finally(() => {
      this.inflightByApp.delete(appPath);
    });
    this.inflightByApp.set(appPath, createPromise);
    return createPromise;
  }

  private findReusable(appPath: string): PreviewSession | undefined {
    for (const internal of this.sessions.values()) {
      if (
        internal.record.worktreePath === appPath &&
        internal.record.status === 'running' &&
        internal.record.previewUrl &&
        internal.serve
      ) {
        return internal.record;
      }
    }
    return undefined;
  }

  private async createFresh(
    req: CreateSessionRequest,
    appPath: string,
  ): Promise<PreviewSession> {
    // Re-check after waiting on another inflight create.
    const reused = this.findReusable(appPath);
    if (reused) return reused;

    const id = randomUUID();
    const record: PreviewSession = {
      id,
      repo: req.repo,
      branch: req.branch,
      status: 'pending',
      createdAt: new Date().toISOString(),
      worktreePath: appPath,
    };
    const internal: InternalSession = { record };
    this.sessions.set(id, internal);

    try {
      record.status = 'starting';

      const config = loadDesignConfig(appPath);
      record.agent = {
        sourceRoots: config.agent?.sourceRoots ?? ['src'],
        styleRoots: config.agent?.styleRoots ?? ['src'],
      };
      const preferredPort = req.port ?? config.preview.port ?? 4300;
      const port = await findFreePort(preferredPort);
      const command = applyPortToCommand(config.preview.command, port);
      const cwd = resolveServeCwd(appPath, config.preview.cwd);

      console.log(
        `[preview-host] session ${id.slice(0, 8)}… starting serve\n` +
          `  app: ${appPath}\n` +
          `  cwd: ${cwd}\n` +
          `  cmd: ${command}`,
      );

      const serve = await startServeProcess({
        command,
        cwd,
        port,
        readyUrl: config.preview.readyUrl ?? '/',
        onLog: (chunk, stream) => {
          const prefix = `[preview:${id.slice(0, 8)}:${stream}]`;
          for (const line of chunk.split(/\r?\n/)) {
            if (line.trim()) console.log(`${prefix} ${line}`);
          }
        },
      });

      internal.serve = serve;
      record.previewUrl = serve.previewUrl;
      record.status = 'running';
      console.log(
        `[preview-host] session ${id.slice(0, 8)}… ready at ${serve.previewUrl}`,
      );
      return record;
    } catch (err) {
      record.status = 'error';
      record.error = err instanceof Error ? err.message : String(err);
      record.previewUrl = undefined;
      console.error(
        `[preview-host] session ${id.slice(0, 8)}… failed: ${record.error}`,
      );
      return record;
    }
  }

  async stop(id: string): Promise<PreviewSession | undefined> {
    const internal = this.sessions.get(id);
    if (!internal) return undefined;

    if (internal.serve) {
      await internal.serve.stop();
      internal.serve = undefined;
    }
    internal.record.status = 'stopped';
    internal.record.previewUrl = undefined;
    return internal.record;
  }
}
