import { spawn } from 'node:child_process';
import {
  getOriginRemoteUrl,
  parseGithubOwnerRepo,
  pushBranchToOrigin,
  redactRemoteUrl,
  runGit,
} from '../git-branch';
import type {
  PushAndCreateMrRequest,
  PushAndCreateMrResult,
  RemoteAdapter,
} from './types';

/**
 * GitHub remote adapter.
 *
 * Auth (local demos):
 * - Prefer authenticated `gh` (`gh auth login` / hosted token).
 * - Or set `GITHUB_TOKEN` / `GH_TOKEN` for REST fallback.
 *
 * Push runs once, immediately before opening the pull request.
 */
export function createGithubRemoteAdapter(
  env: NodeJS.ProcessEnv = process.env,
): RemoteAdapter {
  return {
    id: 'github',
    async pushAndCreateMr(
      req: PushAndCreateMrRequest,
    ): Promise<PushAndCreateMrResult> {
      const remoteUrl = await getOriginRemoteUrl(req.repoRoot);
      if (!remoteUrl) {
        throw new Error(
          'No git remote named origin. Configure origin before Create MR.',
        );
      }
      const parsed = parseGithubOwnerRepo(remoteUrl);
      if (!parsed) {
        throw new Error(
          `origin is not a GitHub remote (${redactRemoteUrl(remoteUrl)}). Use a GitHub repo or a different WUK_DESIGN_REMOTE_ADAPTER.`,
        );
      }

      await assertAuthAvailable(env);

      await pushBranchToOrigin(req.repoRoot, req.branch);

      try {
        const created = await createPullRequest({
          env,
          owner: parsed.owner,
          repo: parsed.repo,
          head: req.branch,
          base: req.base,
          title: req.title,
          body: req.body,
          repoRoot: req.repoRoot,
        });

        return {
          mrUrl: created.url,
          mrId: created.id,
          branch: req.branch,
          base: req.base,
          pushed: true,
          adapterId: 'github',
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        // Push already succeeded — hand the user a compare URL when the token
        // cannot open PRs (common for restricted integration tokens).
        if (/403|not accessible|Resource not accessible|HTTP 401/i.test(message)) {
          const compareUrl = githubCompareUrl(
            parsed.owner,
            parsed.repo,
            req.base,
            req.branch,
          );
          return {
            mrUrl: compareUrl,
            branch: req.branch,
            base: req.base,
            pushed: true,
            adapterId: 'github',
            note: `Branch pushed, but PR create was denied (${message}). Open the compare URL to finish the MR, or use a token/gh identity with pull-request write access.`,
          };
        }
        throw err;
      }
    },
  };
}

function githubCompareUrl(
  owner: string,
  repo: string,
  base: string,
  head: string,
): string {
  return `https://github.com/${owner}/${repo}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}?expand=1`;
}

async function assertAuthAvailable(env: NodeJS.ProcessEnv): Promise<void> {
  if (env['GITHUB_TOKEN'] || env['GH_TOKEN']) return;
  const gh = await runCommand('gh', ['auth', 'status'], env);
  if (gh.code === 0) return;
  throw new Error(
    'GitHub auth missing. For local demos: run `gh auth login`, or set GITHUB_TOKEN (or GH_TOKEN) with `repo` scope. Or set WUK_DESIGN_REMOTE_ADAPTER=mock for an offline dry-run.',
  );
}

async function createPullRequest(opts: {
  env: NodeJS.ProcessEnv;
  owner: string;
  repo: string;
  head: string;
  base: string;
  title: string;
  body: string;
  repoRoot: string;
}): Promise<{ url: string; id?: string }> {
  const viaGh = await tryGhPrCreate(opts);
  if (viaGh) return viaGh;
  return createPullRequestViaApi(opts);
}

async function tryGhPrCreate(opts: {
  env: NodeJS.ProcessEnv;
  owner: string;
  repo: string;
  head: string;
  base: string;
  title: string;
  body: string;
  repoRoot: string;
}): Promise<{ url: string; id?: string } | null> {
  const args = [
    'pr',
    'create',
    '--repo',
    `${opts.owner}/${opts.repo}`,
    '--base',
    opts.base,
    '--head',
    opts.head,
    '--title',
    opts.title,
    '--body',
    opts.body,
  ];
  const result = await runCommand('gh', args, opts.env, opts.repoRoot);
  if (result.code !== 0) {
    const combined = `${result.stderr}\n${result.stdout}`;
    // Permission denied with an authenticated gh — surface to caller so push
    // can still succeed with a compare-URL fallback (do not pretend we have no auth).
    if (/Resource not accessible|HTTP 403|Forbidden/i.test(combined)) {
      throw new Error(
        `gh pr create denied: ${result.stderr || result.stdout || 'forbidden'}`,
      );
    }
    // Fall through to REST when gh is missing or unauthenticated.
    if (/not found|not logged|HTTP 401|gh: command/i.test(combined)) {
      return null;
    }
    // Already exists — recover URL.
    if (/already exists/i.test(combined)) {
      const viewed = await runCommand(
        'gh',
        [
          'pr',
          'view',
          opts.head,
          '--repo',
          `${opts.owner}/${opts.repo}`,
          '--json',
          'url,number',
        ],
        opts.env,
        opts.repoRoot,
      );
      if (viewed.code === 0) {
        try {
          const data = JSON.parse(viewed.stdout) as {
            url?: string;
            number?: number;
          };
          if (data.url) {
            return { url: data.url, id: data.number?.toString() };
          }
        } catch {
          // fall through
        }
      }
    }
    throw new Error(
      `gh pr create failed: ${result.stderr || result.stdout || 'unknown error'}`,
    );
  }
  const url = result.stdout.trim().split('\n').filter(Boolean).at(-1);
  if (!url || !/^https?:\/\//i.test(url)) {
    throw new Error(
      `gh pr create succeeded but returned no URL: ${result.stdout}`,
    );
  }
  return { url };
}

async function resolveGithubToken(
  env: NodeJS.ProcessEnv,
): Promise<string | null> {
  const fromEnv = env['GITHUB_TOKEN'] || env['GH_TOKEN'];
  if (fromEnv?.trim()) return fromEnv.trim();
  const viaGh = await runCommand('gh', ['auth', 'token'], env);
  if (viaGh.code === 0) {
    const token = viaGh.stdout.trim();
    if (token) return token;
  }
  return null;
}

async function createPullRequestViaApi(opts: {
  env: NodeJS.ProcessEnv;
  owner: string;
  repo: string;
  head: string;
  base: string;
  title: string;
  body: string;
}): Promise<{ url: string; id?: string }> {
  const token = await resolveGithubToken(opts.env);
  if (!token) {
    throw new Error(
      'Could not create PR via gh, and GITHUB_TOKEN / GH_TOKEN is unset.',
    );
  }

  const res = await fetch(
    `https://api.github.com/repos/${opts.owner}/${opts.repo}/pulls`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
        'User-Agent': 'wuk-design-preview-host',
      },
      body: JSON.stringify({
        title: opts.title,
        head: opts.head,
        base: opts.base,
        body: opts.body,
      }),
    },
  );

  const payload = (await res.json()) as {
    html_url?: string;
    number?: number;
    message?: string;
    errors?: Array<{ message?: string }>;
  };

  if (res.status === 422) {
    // Pull request may already exist for this head.
    const existing = await fetchExistingPr(opts, token);
    if (existing) return existing;
  }

  if (!res.ok || !payload.html_url) {
    const detail =
      payload.message ||
      payload.errors?.map((e) => e.message).filter(Boolean).join('; ') ||
      `HTTP ${res.status}`;
    throw new Error(`GitHub API create pull request failed: ${detail}`);
  }

  return {
    url: payload.html_url,
    id: payload.number?.toString(),
  };
}

async function fetchExistingPr(
  opts: {
    owner: string;
    repo: string;
    head: string;
    base: string;
  },
  token: string,
): Promise<{ url: string; id?: string } | null> {
  const headRef = `${opts.owner}:${opts.head}`;
  const url = new URL(
    `https://api.github.com/repos/${opts.owner}/${opts.repo}/pulls`,
  );
  url.searchParams.set('state', 'open');
  url.searchParams.set('head', headRef);
  url.searchParams.set('base', opts.base);

  const res = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'wuk-design-preview-host',
    },
  });
  if (!res.ok) return null;
  const list = (await res.json()) as Array<{
    html_url?: string;
    number?: number;
  }>;
  const first = list[0];
  if (!first?.html_url) return null;
  return { url: first.html_url, id: first.number?.toString() };
}

function runCommand(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  cwd?: string,
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolvePromise) => {
    const child = spawn(command, args, {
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

/** Exported for tests / diagnostics — resolves default MR base branch. */
export async function resolveDefaultBaseBranch(
  repoRoot: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  const fromEnv = env['WUK_DESIGN_MR_BASE']?.trim();
  if (fromEnv) return fromEnv;

  for (const candidate of ['main', 'master']) {
    const local = await runGit(repoRoot, [
      'show-ref',
      '--verify',
      '--quiet',
      `refs/heads/${candidate}`,
    ]);
    if (local.code === 0) return candidate;
    const remote = await runGit(repoRoot, [
      'show-ref',
      '--verify',
      '--quiet',
      `refs/remotes/origin/${candidate}`,
    ]);
    if (remote.code === 0) return candidate;
  }
  return 'main';
}
