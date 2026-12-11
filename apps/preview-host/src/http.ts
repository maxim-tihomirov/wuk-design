import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type {
  AgentEditRequest,
  CreateMrRequest,
  NewBranchRequest,
  SwitchBranchRequest,
} from './agent/types';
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

      const agentEditMatch = pathname.match(
        /^\/sessions\/([^/]+)\/agent\/edit$/,
      );
      if (agentEditMatch && req.method === 'POST') {
        const id = agentEditMatch[1];
        if (!manager.get(id)) {
          sendJson(res, 404, { error: 'session not found' });
          return;
        }
        const body = await readJson<AgentEditRequest>(req);
        if (!body.message?.trim()) {
          sendJson(res, 400, { error: 'message is required' });
          return;
        }
        const result = await manager.runAgentEdit(id, body);
        const session = manager.get(id);
        const agent = await manager.getAgentStateAsync(id);
        sendJson(res, 200, { ...result, session, agent });
        return;
      }

      const agentCreateMrMatch = pathname.match(
        /^\/sessions\/([^/]+)\/agent\/create-mr$/,
      );
      if (agentCreateMrMatch && req.method === 'POST') {
        const id = agentCreateMrMatch[1];
        if (!manager.get(id)) {
          sendJson(res, 404, { error: 'session not found' });
          return;
        }
        const body = await readJson<CreateMrRequest>(req);
        const result = await manager.createMergeRequest(id, body);
        sendJson(res, 200, {
          ...result,
          session: manager.get(id),
        });
        return;
      }

      const agentNewBranchMatch = pathname.match(
        /^\/sessions\/([^/]+)\/agent\/new-branch$/,
      );
      if (agentNewBranchMatch && req.method === 'POST') {
        const id = agentNewBranchMatch[1];
        if (!manager.get(id)) {
          sendJson(res, 404, { error: 'session not found' });
          return;
        }
        const body = await readJson<NewBranchRequest>(req);
        const result = await manager.createNewDesignBranch(id, body.name);
        sendJson(res, 200, {
          ...result,
          session: manager.get(id),
        });
        return;
      }

      const agentBranchMatch = pathname.match(
        /^\/sessions\/([^/]+)\/agent\/branch$/,
      );
      if (agentBranchMatch && req.method === 'POST') {
        const id = agentBranchMatch[1];
        if (!manager.get(id)) {
          sendJson(res, 404, { error: 'session not found' });
          return;
        }
        const body = await readJson<SwitchBranchRequest>(req);
        if (!body.branch?.trim()) {
          sendJson(res, 400, { error: 'branch is required' });
          return;
        }
        const result = await manager.switchAgentBranch(id, body.branch);
        sendJson(res, 200, {
          ...result,
          session: manager.get(id),
        });
        return;
      }

      const agentStateMatch = pathname.match(
        /^\/sessions\/([^/]+)\/agent$/,
      );
      if (agentStateMatch && req.method === 'GET') {
        const id = agentStateMatch[1];
        const agent = await manager.getAgentStateAsync(id);
        if (!agent) {
          sendJson(res, 404, { error: 'session not found' });
          return;
        }
        sendJson(res, 200, {
          session: manager.get(id),
          agent,
        });
        return;
      }

      const commentsMatch = pathname.match(
        /^\/sessions\/([^/]+)\/comments$/,
      );
      if (commentsMatch) {
        const id = commentsMatch[1];
        if (!manager.get(id)) {
          sendJson(res, 404, { error: 'session not found' });
          return;
        }
        if (req.method === 'GET') {
          const comments = await manager.listComments(id);
          sendJson(res, 200, {
            comments,
            branch: manager.get(id)?.branch ?? null,
          });
          return;
        }
        if (req.method === 'POST') {
          const body = await readJson<{
            body?: string;
            path?: {
              cssPath?: string;
              xpath?: string;
              tagName?: string;
              textSnippet?: string;
            };
            author?: string;
          }>(req);
          if (!body.body?.trim()) {
            sendJson(res, 400, { error: 'body is required' });
            return;
          }
          if (!body.path?.cssPath?.trim()) {
            sendJson(res, 400, { error: 'path.cssPath is required' });
            return;
          }
          const comment = await manager.addComment(id, {
            body: body.body,
            path: {
              cssPath: body.path.cssPath,
              xpath: body.path.xpath,
              tagName: body.path.tagName,
              textSnippet: body.path.textSnippet,
            },
            author: body.author,
          });
          sendJson(res, 201, {
            comment,
            comments: await manager.listComments(id),
            branch: manager.get(id)?.branch ?? null,
          });
          return;
        }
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
          sendJson(res, 200, {
            session,
            agent: await manager.getAgentStateAsync(id),
          });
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
