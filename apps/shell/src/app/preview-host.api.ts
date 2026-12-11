import type { SelectPayload } from '@wuk-design/design-sdk';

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

export interface AgentState {
  branch: string | null;
  history: DraftChange[];
  branches: Array<{ name: string; active: boolean; draft: boolean }>;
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

/** Direct to preview-host by default; shell proxy also maps /health and /sessions. */
export const PREVIEW_HOST = 'http://127.0.0.1:8787';

/** In-repo Angular fixture — preview-host starts real `nx serve` / HMR for this path. */
export const DEFAULT_PREVIEW_REPO = 'local://demo-app';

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
