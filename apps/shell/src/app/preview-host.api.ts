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

export async function fetchHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${PREVIEW_HOST}/health`);
    return res.ok;
  } catch {
    return false;
  }
}

export async function createPreviewSession(
  repo: string,
): Promise<PreviewSession | null> {
  try {
    const res = await fetch(`${PREVIEW_HOST}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repo }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { session: PreviewSession };
    return data.session;
  } catch {
    return null;
  }
}
