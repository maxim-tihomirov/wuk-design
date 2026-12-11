import { createGithubRemoteAdapter } from './github-adapter';
import { createMockRemoteAdapter } from './mock-adapter';
import type { RemoteAdapter } from './types';

/**
 * Resolve the forge adapter used by Create MR.
 *
 * - `github` (default): push + open a GitHub pull request via `gh` or REST.
 * - `mock`: offline dry-run (no push, fake URL) for demos without auth.
 *
 * Env: `WUK_DESIGN_REMOTE_ADAPTER=github|mock`
 */
export function resolveRemoteAdapter(
  env: NodeJS.ProcessEnv = process.env,
): RemoteAdapter {
  const name = (env['WUK_DESIGN_REMOTE_ADAPTER'] ?? 'github').toLowerCase();
  switch (name) {
    case 'github':
      return createGithubRemoteAdapter(env);
    case 'mock':
      return createMockRemoteAdapter();
    default:
      console.warn(
        `[design-agent] unknown WUK_DESIGN_REMOTE_ADAPTER="${name}", falling back to github`,
      );
      return createGithubRemoteAdapter(env);
  }
}
