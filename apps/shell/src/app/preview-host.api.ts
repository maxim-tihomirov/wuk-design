import type { DomPath, ReadonlyComment, SelectPayload } from '@wuk-design/design-sdk';

export interface PreviewSession {
  id: string;
  repo: string;
  branch?: string;
  worktreePath?: string;
  previewUrl?: string;
  status: 'pending' | 'starting' | 'running' | 'stopped' | 'error';
  error?: string;
  createdAt: string;
}

export interface DraftChange {
  id: string;
  branch: string;
  message: string;
  summary: string;
  files: Array<{ path: string; summary: string }>;
  selectedPath?: string;
  commitSha?: string;
  createdAt: string;
  adapterId: string;
}

export interface DesignBranchInfo {
  name: string;
  active: boolean;
  draft: boolean;
  pushed?: boolean;
  mrUrl?: string;
}

export interface AgentState {
  branch: string | null;
  history: DraftChange[];
  branches: DesignBranchInfo[];
}

export interface AgentEditResponse {
  change?: DraftChange;
  branch: string;
  branchCreated: boolean;
  history: DraftChange[];
  reply: string;
  session?: PreviewSession;
  agent?: AgentState;
  error?: string;
}

export interface CreateMrResponse {
  branch: string;
  base: string;
  mrUrl: string;
  mrId?: string;
  pushed: boolean;
  adapterId: string;
  note?: string;
  reply: string;
  agent?: AgentState;
  session?: PreviewSession;
  error?: string;
}

export interface SwitchBranchResponse {
  branch: string;
  reply: string;
  materialized?: boolean;
  agent?: AgentState;
  session?: PreviewSession;
  error?: string;
}

export interface NewBranchResponse {
  branch: string;
  created: boolean;
  materialized: boolean;
  reply: string;
  agent?: AgentState;
  session?: PreviewSession;
  error?: string;
}

/** Direct to preview-host by default; shell proxy also maps /health and /sessions. */
export const PREVIEW_HOST = 'http://127.0.0.1:8787';

/** In-repo Angular fixture — preview-host starts real `nx serve` / HMR for this path. */
export const DEFAULT_PREVIEW_REPO =
  (typeof location !== 'undefined'
    ? new URLSearchParams(location.search).get('repo')?.trim()
    : '') || 'local://demo-app';

export async function fetchHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${PREVIEW_HOST}/health`);
    return res.ok;
  } catch {
    return false;
  }
}

export async function createPreviewSession(
  repo: string = DEFAULT_PREVIEW_REPO,
): Promise<PreviewSession | null> {
  try {
    const res = await fetch(`${PREVIEW_HOST}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repo }),
    });
    const data = (await res.json()) as {
      session?: PreviewSession;
      error?: string;
    };
    if (!res.ok) {
      console.error('createPreviewSession failed', data.error ?? res.status);
      return data.session ?? null;
    }
    return data.session ?? null;
  } catch {
    return null;
  }
}

export async function fetchAgentState(
  sessionId: string,
): Promise<AgentState | null> {
  try {
    const res = await fetch(`${PREVIEW_HOST}/sessions/${sessionId}/agent`);
    if (!res.ok) return null;
    const data = (await res.json()) as { agent?: AgentState };
    return data.agent ?? null;
  } catch {
    return null;
  }
}

/** Send a chat turn to the single Design Agent (edits worktree; no push). */
export async function runAgentEdit(
  sessionId: string,
  message: string,
  selected?: SelectPayload | null,
): Promise<AgentEditResponse | null> {
  try {
    const res = await fetch(
      `${PREVIEW_HOST}/sessions/${sessionId}/agent/edit`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, selected: selected ?? null }),
      },
    );
    const data = (await res.json()) as AgentEditResponse;
    if (!res.ok) {
      return {
        change: data.change,
        branch: data.branch,
        branchCreated: false,
        history: data.history ?? [],
        reply: data.error ?? `Agent edit failed (${res.status})`,
        error: data.error ?? `HTTP ${res.status}`,
      };
    }
    return data;
  } catch (err) {
    const messageText = err instanceof Error ? err.message : String(err);
    return {
      branch: '',
      branchCreated: false,
      history: [],
      reply: `Agent unreachable: ${messageText}`,
      error: messageText,
    } as AgentEditResponse;
  }
}

/** Push active design branch (first remote write) then open MR against base. */
export async function createMergeRequest(
  sessionId: string,
  opts: { title?: string; body?: string; base?: string } = {},
): Promise<CreateMrResponse> {
  try {
    const res = await fetch(
      `${PREVIEW_HOST}/sessions/${sessionId}/agent/create-mr`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts),
      },
    );
    const data = (await res.json()) as CreateMrResponse & { error?: string };
    if (!res.ok) {
      return {
        branch: data.branch ?? '',
        base: data.base ?? '',
        mrUrl: data.mrUrl ?? '',
        pushed: false,
        adapterId: data.adapterId ?? '',
        reply: data.error ?? `Create MR failed (${res.status})`,
        error: data.error ?? `HTTP ${res.status}`,
        agent: data.agent,
      };
    }
    return data;
  } catch (err) {
    const messageText = err instanceof Error ? err.message : String(err);
    return {
      branch: '',
      base: '',
      mrUrl: '',
      pushed: false,
      adapterId: '',
      reply: `Create MR unreachable: ${messageText}`,
      error: messageText,
    };
  }
}

/** Readonly DOM comments for the session's active design branch. */
export interface SessionComment extends ReadonlyComment {
  sessionId?: string;
  branch?: string | null;
}

export interface CommentsResponse {
  comments: SessionComment[];
  branch: string | null;
  error?: string;
}

export async function fetchComments(
  sessionId: string,
): Promise<CommentsResponse> {
  try {
    const res = await fetch(
      `${PREVIEW_HOST}/sessions/${sessionId}/comments`,
    );
    const data = (await res.json()) as CommentsResponse & { error?: string };
    if (!res.ok) {
      return {
        comments: [],
        branch: null,
        error: data.error ?? `HTTP ${res.status}`,
      };
    }
    return {
      comments: data.comments ?? [],
      branch: data.branch ?? null,
    };
  } catch (err) {
    const messageText = err instanceof Error ? err.message : String(err);
    return { comments: [], branch: null, error: messageText };
  }
}

export async function addComment(
  sessionId: string,
  input: { body: string; path: DomPath; author?: string },
): Promise<CommentsResponse & { comment?: SessionComment }> {
  try {
    const res = await fetch(
      `${PREVIEW_HOST}/sessions/${sessionId}/comments`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
    );
    const data = (await res.json()) as CommentsResponse & {
      comment?: SessionComment;
      error?: string;
    };
    if (!res.ok) {
      return {
        comments: data.comments ?? [],
        branch: data.branch ?? null,
        error: data.error ?? `HTTP ${res.status}`,
      };
    }
    return {
      comment: data.comment,
      comments: data.comments ?? [],
      branch: data.branch ?? null,
    };
  } catch (err) {
    const messageText = err instanceof Error ? err.message : String(err);
    return { comments: [], branch: null, error: messageText };
  }
}

/** Select which local design/* branch Create MR will push; restores worktree from tip. */
export async function switchDesignBranch(
  sessionId: string,
  branch: string,
): Promise<SwitchBranchResponse> {
  try {
    const res = await fetch(
      `${PREVIEW_HOST}/sessions/${sessionId}/agent/branch`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ branch }),
      },
    );
    const data = (await res.json()) as SwitchBranchResponse & { error?: string };
    if (!res.ok) {
      return {
        branch: data.branch ?? '',
        reply: data.error ?? `Branch switch failed (${res.status})`,
        error: data.error ?? `HTTP ${res.status}`,
        agent: data.agent,
      };
    }
    return data;
  } catch (err) {
    const messageText = err instanceof Error ? err.message : String(err);
    return {
      branch: '',
      reply: `Branch switch unreachable: ${messageText}`,
      error: messageText,
    };
  }
}

/** Create a fresh local design/* branch from the MR base and make it active. */
export async function createNewDesignBranch(
  sessionId: string,
  name?: string,
): Promise<NewBranchResponse> {
  try {
    const res = await fetch(
      `${PREVIEW_HOST}/sessions/${sessionId}/agent/new-branch`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(name ? { name } : {}),
      },
    );
    const data = (await res.json()) as NewBranchResponse & { error?: string };
    if (!res.ok) {
      return {
        branch: data.branch ?? '',
        created: false,
        materialized: false,
        reply: data.error ?? `New branch failed (${res.status})`,
        error: data.error ?? `HTTP ${res.status}`,
        agent: data.agent,
      };
    }
    return data;
  } catch (err) {
    const messageText = err instanceof Error ? err.message : String(err);
    return {
      branch: '',
      created: false,
      materialized: false,
      reply: `New branch unreachable: ${messageText}`,
      error: messageText,
    };
  }
}
