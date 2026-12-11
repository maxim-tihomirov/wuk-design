import type {
  PushAndCreateMrRequest,
  PushAndCreateMrResult,
  RemoteAdapter,
} from './types';

/**
 * Offline / CI remote adapter: does **not** push or call a forge.
 * Useful when `GITHUB_TOKEN` / `gh` are unavailable.
 */
export function createMockRemoteAdapter(): RemoteAdapter {
  return {
    id: 'mock',
    async pushAndCreateMr(
      req: PushAndCreateMrRequest,
    ): Promise<PushAndCreateMrResult> {
      const slug = req.branch.replace(/[^a-zA-Z0-9._/-]+/g, '-');
      return {
        mrUrl: `https://example.invalid/mock-mr/${encodeURIComponent(slug)}`,
        mrId: 'mock',
        branch: req.branch,
        base: req.base,
        pushed: false,
        adapterId: 'mock',
        note:
          'Mock remote adapter — no git push and no real MR. Set WUK_DESIGN_REMOTE_ADAPTER=github with gh auth or GITHUB_TOKEN for a real push+PR.',
      };
    },
  };
}
