/** Session representing one live preview of a target app worktree. */
export interface PreviewSession {
  id: string;
  /** Git remote or local path of the target application. */
  repo: string;
  /** Design branch (created on first Design Agent edit; local only). */
  branch?: string;
  /** Absolute path to the app / worktree on disk. */
  worktreePath?: string;
  /** URL the shell should embed (ng serve). */
  previewUrl?: string;
  /** Process status of the hosted ng serve. */
  status: 'pending' | 'starting' | 'running' | 'stopped' | 'error';
  error?: string;
  createdAt: string;
  /** Hints from design.config for the Design Agent. */
  agent?: {
    sourceRoots: string[];
    styleRoots: string[];
  };
}

export interface CreateSessionRequest {
  /**
   * Local app path or alias.
   * Examples: `local://demo-app`, `apps/demo-app`, absolute path.
   * Remote git URLs are not supported yet.
   */
  repo: string;
  branch?: string;
  /** Optional override for ng serve / Nx serve port. */
  port?: number;
}

export interface CreateSessionResponse {
  session: PreviewSession;
}
