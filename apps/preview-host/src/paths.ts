import { existsSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';

/** Walk up from cwd to find the Nx workspace root (directory with nx.json). */
export function findWorkspaceRoot(start = process.cwd()): string {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, 'nx.json'))) return dir;
    const parent = resolve(dir, '..');
    if (parent === dir) {
      return resolve(start);
    }
    dir = parent;
  }
}

/**
 * Resolve CreateSessionRequest.repo to an absolute app path on disk.
 *
 * Supported forms for the in-repo fixture / local demos:
 * - `local://demo-app` → `<workspace>/apps/demo-app`
 * - `demo-app` → `<workspace>/apps/demo-app` when that folder exists
 * - relative path (`apps/demo-app`) → resolved from workspace root
 * - absolute path → used as-is
 *
 * Remote git URLs are rejected until clone/worktree lands.
 */
export function resolveAppPath(repo: string, workspaceRoot: string): string {
  const trimmed = repo.trim();
  if (!trimmed) {
    throw new Error('repo is required');
  }

  if (/^(https?:\/\/|git@|ssh:\/\/)/i.test(trimmed)) {
    throw new Error(
      'Remote git repos are not wired yet. Use a local path such as local://demo-app or apps/demo-app.',
    );
  }

  let candidate = trimmed;
  if (/^local:\/\//i.test(trimmed)) {
    const name = trimmed.replace(/^local:\/\//i, '').replace(/^\/+/, '');
    candidate = join('apps', name);
  } else if (!trimmed.includes('/') && !trimmed.includes('\\')) {
    const asApp = join(workspaceRoot, 'apps', trimmed);
    if (existsSync(asApp)) {
      candidate = join('apps', trimmed);
    }
  }

  const absolute = isAbsolute(candidate)
    ? candidate
    : resolve(workspaceRoot, candidate);

  if (!existsSync(absolute)) {
    throw new Error(`App path does not exist: ${absolute}`);
  }
  return absolute;
}

/** Resolve preview.cwd from design.config relative to the app path. */
export function resolveServeCwd(appPath: string, cwdHint?: string): string {
  if (!cwdHint || cwdHint === '.' || cwdHint === './') return appPath;
  return isAbsolute(cwdHint) ? cwdHint : resolve(appPath, cwdHint);
}
