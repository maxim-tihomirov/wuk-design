import { spawn } from 'node:child_process';
import { existsSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/**
 * Local-only git helpers for design branches.
 * Never push — drafts stay off remote until the Create MR flow (WD-11).
 *
 * Commits are written onto `refs/heads/<branch>` via a temporary index so the
 * developer's current HEAD (e.g. a platform feature branch) is not switched.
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

export async function ensureLocalBranch(
  repoRoot: string,
  branch: string,
): Promise<{ created: boolean }> {
  if (await localBranchExists(repoRoot, branch)) {
    return { created: false };
  }
  const result = await runGit(repoRoot, ['branch', branch, 'HEAD']);
  if (result.code !== 0) {
    throw new Error(
      `Failed to create local branch ${branch}: ${result.stderr || result.stdout}`,
    );
  }
  return { created: true };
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

function runGit(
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
