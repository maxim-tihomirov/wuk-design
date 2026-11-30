import { randomUUID } from 'node:crypto';
import type { CreateSessionRequest, PreviewSession } from './types.js';

/**
 * Owns preview sessions: clone/worktree + ng serve lifecycle.
 *
 * Locked architecture (mvp-spec §8):
 * - This service hosts `ng serve` with HMR — not the Design Agent.
 * - The agent only edits files in the worktree; HMR updates the preview.
 *
 * Full clone/worktree/ng-serve orchestration is TODO; this stub returns
 * structured session records and documents the intended flow in README.
 */
export class SessionManager {
  private readonly sessions = new Map<string, PreviewSession>();

  list(): PreviewSession[] {
    return [...this.sessions.values()];
  }

  get(id: string): PreviewSession | undefined {
    return this.sessions.get(id);
  }

  async create(req: CreateSessionRequest): Promise<PreviewSession> {
    const id = randomUUID();
    const session: PreviewSession = {
      id,
      repo: req.repo,
      branch: req.branch,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    this.sessions.set(id, session);

    // TODO: clone or attach worktree under .worktrees/<id>
    // TODO: read design.config from the worktree
    // TODO: spawn `ng serve --port <p> --host 0.0.0.0` and track the child process
    // TODO: set previewUrl once the serve is ready (HMR)

    session.status = 'starting';
    // Stub: pretend a local ng serve is available for shell wiring.
    const port = req.port ?? 4200;
    session.previewUrl = `http://127.0.0.1:${port}`;
    session.status = 'running';
    session.worktreePath = undefined; // filled once clone/worktree lands

    return session;
  }

  async stop(id: string): Promise<PreviewSession | undefined> {
    const session = this.sessions.get(id);
    if (!session) return undefined;
    // TODO: kill ng serve child process; optionally prune worktree
    session.status = 'stopped';
    session.previewUrl = undefined;
    return session;
  }
}
