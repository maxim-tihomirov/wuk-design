import { spawn } from 'node:child_process';
import { existsSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/**
 * Local git helpers for design branches.
 *
 * Commits are written onto `refs/heads/<branch>` via a temporary index so the
 * developer's current HEAD (e.g. a platform feature branch) is not switched.
 * Push stays out of these helpers — Create MR owns the only push (WD-11).
 */

export function findGitRoot(start: string): string | null {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, '.git'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export async function localBranchExists(
  repoRoot: string,
  branch: string,
): Promise<boolean> {
  const result = await runGit(repoRoot, [
    'show-ref',
    '--verify',
    '--quiet',
    `refs/heads/${branch}`,
  ]);
  return result.code === 0;
}

/** List local `design/*` branches (newest tip first). */
export async function listLocalDesignBranches(
  repoRoot: string,
): Promise<string[]> {
  const result = await runGit(repoRoot, [
    'for-each-ref',
    '--sort=-committerdate',
    '--format=%(refname:short)',
    'refs/heads/design/*',
  ]);
  if (result.code !== 0) {
    return [];
  }
  return result.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter((name) => name.startsWith('design/'));
}

export async function ensureLocalBranch(
  repoRoot: string,
  branch: string,
  /** Prefer origin/main (or MR base) so Create MR diffs stay design-only. */
  startPoint = 'HEAD',
): Promise<{ created: boolean }> {
  if (await localBranchExists(repoRoot, branch)) {
    return { created: false };
  }
  const result = await runGit(repoRoot, ['branch', branch, startPoint]);
  if (result.code !== 0) {
    throw new Error(
      `Failed to create local branch ${branch}: ${result.stderr || result.stdout}`,
    );
  }
  return { created: true };
}

/** Best start-point for a new design branch (origin/<base>, <base>, else HEAD). */
export async function resolveDesignBranchStartPoint(
  repoRoot: string,
  baseBranch: string,
): Promise<string> {
  for (const candidate of [`origin/${baseBranch}`, baseBranch]) {
    const check = await runGit(repoRoot, [
      'rev-parse',
      '--verify',
      candidate,
    ]);
    if (check.code === 0) return candidate;
  }
  return 'HEAD';
}

/** Push a local ref to origin without checking it out. */
export async function pushBranchToOrigin(
  repoRoot: string,
  branch: string,
): Promise<void> {
  const result = await runGit(repoRoot, [
    'push',
    '-u',
    'origin',
    `refs/heads/${branch}:refs/heads/${branch}`,
  ]);
  if (result.code !== 0) {
    throw new Error(
      `git push failed for ${branch}: ${result.stderr || result.stdout}`,
    );
  }
}

/**
 * Restore worktree paths from a branch tip without switching HEAD.
 * Used when the shell switches the active design branch so HMR reflects it.
 */
export async function materializeBranchPaths(opts: {
  repoRoot: string;
  branch: string;
  /** Paths relative to repoRoot (directories or files). */
  paths: string[];
}): Promise<void> {
  const { repoRoot, branch, paths } = opts;
  const cleaned = paths.map((p) => p.trim()).filter(Boolean);
  if (cleaned.length === 0) {
    throw new Error('materializeBranchPaths requires at least one path');
  }
  if (!(await localBranchExists(repoRoot, branch))) {
    throw new Error(`Local branch not found: ${branch}`);
  }
  const result = await runGit(repoRoot, [
    'checkout',
    branch,
    '--',
    ...cleaned,
  ]);
  if (result.code !== 0) {
    throw new Error(
      `Failed to materialize ${branch} into worktree: ${result.stderr || result.stdout}`,
    );
  }
}

export async function getOriginRemoteUrl(
  repoRoot: string,
): Promise<string | null> {
  const result = await runGit(repoRoot, ['remote', 'get-url', 'origin']);
  if (result.code !== 0) return null;
  const url = result.stdout.trim();
  return url || null;
}

/** Strip credentials from a remote URL before logging or parsing. */
export function redactRemoteUrl(remoteUrl: string): string {
  return remoteUrl.replace(
    /^(https?:\/\/)([^/@]+)@/i,
    '$1***@',
  );
}

export function parseGithubOwnerRepo(
  remoteUrl: string,
): { owner: string; repo: string } | null {
  const trimmed = remoteUrl.trim().replace(/\.git$/i, '');
  const ssh = trimmed.match(/^git@github\.com:([^/]+)\/([^/]+)$/i);
  if (ssh) return { owner: ssh[1], repo: ssh[2] };
  // https://github.com/owner/repo
  // https://x-access-token:TOKEN@github.com/owner/repo (cloud agents)
  const https = trimmed.match(
    /^https?:\/\/(?:[^/@]+@)?github\.com\/([^/]+)\/([^/]+)$/i,
  );
  if (https) return { owner: https[1], repo: https[2] };
  return null;
}

export function runGit(
  cwd: string,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolvePromise) => {
    const child = spawn('git', args, {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c: Buffer) => {
      stdout += c.toString('utf8');
    });
    child.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf8');
    });
    child.on('error', (err) => {
      resolvePromise({ code: 1, stdout, stderr: err.message });
    });
    child.on('close', (code) => {
      resolvePromise({ code: code ?? 1, stdout, stderr });
    });
  });
}

/**
 * Commit only the given worktree-relative paths onto `branch` without
 * checking it out. Working tree files are assumed already written.
 */
export async function commitPathsOnBranch(opts: {
  repoRoot: string;
  branch: string;
  /** Paths relative to repoRoot */
  paths: string[];
  message: string;
}): Promise<string> {
  const { repoRoot, branch, paths, message } = opts;
  if (paths.length === 0) {
    throw new Error('commitPathsOnBranch requires at least one path');
  }

  const indexFile = join(
    repoRoot,
    '.git',
    `wuk-design-index-${process.pid}-${Date.now()}`,
  );
  const env = { ...process.env, GIT_INDEX_FILE: indexFile };

  try {
    const parent = await runGit(repoRoot, ['rev-parse', branch], env);
    if (parent.code !== 0) {
      throw new Error(`Branch ${branch} missing: ${parent.stderr}`);
    }
    const parentSha = parent.stdout.trim();

    const readTree = await runGit(repoRoot, ['read-tree', parentSha], env);
    if (readTree.code !== 0) {
      throw new Error(`read-tree failed: ${readTree.stderr}`);
    }

    const add = await runGit(repoRoot, ['add', '--', ...paths], env);
    if (add.code !== 0) {
      throw new Error(`git add failed: ${add.stderr}`);
    }

    const writeTree = await runGit(repoRoot, ['write-tree'], env);
    if (writeTree.code !== 0) {
      throw new Error(`write-tree failed: ${writeTree.stderr}`);
    }
    const tree = writeTree.stdout.trim();

    const commit = await runGit(
      repoRoot,
      ['commit-tree', tree, '-p', parentSha, '-m', message],
      env,
    );
    if (commit.code !== 0) {
      throw new Error(`commit-tree failed: ${commit.stderr}`);
    }
    const sha = commit.stdout.trim();

    const update = await runGit(repoRoot, [
      'update-ref',
      `refs/heads/${branch}`,
      sha,
    ]);
    if (update.code !== 0) {
      throw new Error(`update-ref failed: ${update.stderr}`);
    }
    return sha;
  } finally {
    try {
      unlinkSync(indexFile);
    } catch {
      // ignore missing temp index
    }
  }
}
