import { randomUUID } from 'node:crypto';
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

  constructor(workspaceRoot = findWorkspaceRoot()) {
    this.workspaceRoot = workspaceRoot;
  }

  list(): PreviewSession[] {
    return [...this.sessions.values()].map((s) => s.record);
  }

  get(id: string): PreviewSession | undefined {
    return this.sessions.get(id)?.record;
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
