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
