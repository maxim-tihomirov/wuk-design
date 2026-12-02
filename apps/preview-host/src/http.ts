import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { SessionManager } from './session-manager';
import type { CreateSessionRequest } from './types';

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(payload);
}

async function readJson<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {} as T;
  return JSON.parse(raw) as T;
}

export function createPreviewHostServer(manager = new SessionManager()) {
  return createServer(async (req, res) => {
    const url = new URL(
      req.url ?? '/',
      `http://${req.headers.host ?? 'localhost'}`,
    );
    const { pathname } = url;

    if (req.method === 'OPTIONS') {
      sendJson(res, 204, null);
      return;
    }

    try {
      if (req.method === 'GET' && pathname === '/health') {
        sendJson(res, 200, { ok: true, service: 'preview-host' });
        return;
      }

      if (req.method === 'GET' && pathname === '/sessions') {
        sendJson(res, 200, { sessions: manager.list() });
        return;
      }

      if (req.method === 'POST' && pathname === '/sessions') {
        const body = await readJson<CreateSessionRequest>(req);
        if (!body.repo) {
          sendJson(res, 400, { error: 'repo is required' });
          return;
        }
        const session = await manager.create(body);
        if (session.status === 'error') {
          sendJson(res, 500, {
            error: session.error ?? 'failed to start preview',
            session,
          });
          return;
        }
        sendJson(res, 201, { session });
        return;
      }

      const sessionMatch = pathname.match(/^\/sessions\/([^/]+)$/);
      if (sessionMatch) {
        const id = sessionMatch[1];
        if (req.method === 'GET') {
          const session = manager.get(id);
          if (!session) {
            sendJson(res, 404, { error: 'session not found' });
            return;
          }
          sendJson(res, 200, { session });
          return;
        }
        if (req.method === 'DELETE') {
          const session = await manager.stop(id);
          if (!session) {
            sendJson(res, 404, { error: 'session not found' });
            return;
          }
          sendJson(res, 200, { session });
          return;
        }
      }

      sendJson(res, 404, { error: 'not found' });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      sendJson(res, 500, { error: message });
    }
  });
}
