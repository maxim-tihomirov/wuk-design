import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';

export async function findFreePort(preferred: number): Promise<number> {
  const start = Number.isFinite(preferred) && preferred > 0 ? preferred : 4300;
  for (let port = start; port < start + 40; port++) {
    if (await canListen(port)) return port;
  }
  throw new Error(`No free port near ${start}`);
}

function canListen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.unref();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, '127.0.0.1');
  });
}

export interface SpawnServeOptions {
  command: string;
  cwd: string;
  port: number;
  readyUrl?: string;
  /** Max wait for the first compile / HTTP ready. */
  readyTimeoutMs?: number;
  onLog?: (chunk: string, stream: 'stdout' | 'stderr') => void;
}

export interface ManagedServe {
  child: ChildProcess;
  port: number;
  previewUrl: string;
  stop: () => Promise<void>;
}

/**
 * Spawn the design.config preview command and wait until HTTP responds.
 */
export async function startServeProcess(
  options: SpawnServeOptions,
): Promise<ManagedServe> {
  const readyTimeoutMs = options.readyTimeoutMs ?? 120_000;
  const previewUrl = `http://127.0.0.1:${options.port}`;
  const readyPath = options.readyUrl?.startsWith('http')
    ? options.readyUrl
    : `${previewUrl}${normalizeReadyPath(options.readyUrl)}`;

  const child = spawn(options.command, {
    cwd: options.cwd,
    env: {
      ...process.env,
      // Prefer browser-friendly host in Angular CLI logs / HMR client.
      NG_CLI_ANALYTICS: 'false',
    },
    shell: true,
    // New process group so we can signal the whole ng/nx tree on stop.
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const log = (chunk: Buffer | string, stream: 'stdout' | 'stderr') => {
    const text = chunk.toString();
    options.onLog?.(text, stream);
  };
  child.stdout?.on('data', (c) => log(c, 'stdout'));
  child.stderr?.on('data', (c) => log(c, 'stderr'));

  let exitError: Error | undefined;
  child.once('error', (err) => {
    exitError = err;
  });
  child.once('exit', (code, signal) => {
    if (code && code !== 0) {
      exitError = new Error(
        `Serve process exited early (code=${code}, signal=${signal ?? 'none'})`,
      );
    }
  });

  try {
    await waitForHttp(readyPath, readyTimeoutMs, () => exitError);
  } catch (err) {
    await stopChild(child);
    throw err;
  }

  return {
    child,
    port: options.port,
    previewUrl,
    stop: () => stopChild(child),
  };
}

function normalizeReadyPath(readyUrl?: string): string {
  if (!readyUrl || readyUrl === '/') return '/';
  return readyUrl.startsWith('/') ? readyUrl : `/${readyUrl}`;
}

async function waitForHttp(
  url: string,
  timeoutMs: number,
  getFatal: () => Error | undefined,
): Promise<void> {
  const started = Date.now();
  let lastError = 'not started';

  while (Date.now() - started < timeoutMs) {
    const fatal = getFatal();
    if (fatal) throw fatal;

    try {
      const res = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(2000),
      });
      // Any HTTP response means the listener is up (Angular may 200/304).
      if (res.status > 0) return;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await sleep(400);
  }

  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for ${url} (${lastError})`,
  );
}

async function stopChild(child: ChildProcess): Promise<void> {
  if (child.killed || child.exitCode !== null) return;

  await new Promise<void>((resolve) => {
    const done = () => resolve();
    child.once('exit', done);

    try {
      if (process.platform !== 'win32' && child.pid) {
        process.kill(-child.pid, 'SIGTERM');
      } else {
        child.kill('SIGTERM');
      }
    } catch {
      try {
        child.kill('SIGTERM');
      } catch {
        resolve();
        return;
      }
    }

    const forceTimer = setTimeout(() => {
      try {
        if (process.platform !== 'win32' && child.pid) {
          process.kill(-child.pid, 'SIGKILL');
        } else {
          child.kill('SIGKILL');
        }
      } catch {
        /* already gone */
      }
      resolve();
    }, 4000);
    forceTimer.unref?.();

    child.once('exit', () => clearTimeout(forceTimer));
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
