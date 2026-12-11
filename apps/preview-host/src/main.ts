#!/usr/bin/env tsx
// @nx-target-name: serve
import { createPreviewHostServer } from './http';
import { findWorkspaceRoot } from './paths';
import { SessionManager } from './session-manager';

const port = Number(process.env['PORT'] ?? 8787);
const workspaceRoot = findWorkspaceRoot();
const manager = new SessionManager(workspaceRoot);
const llmAdapter = (process.env['WUK_DESIGN_LLM_ADAPTER'] ?? 'mock').toLowerCase();

const server = createPreviewHostServer(manager);
server.listen(port, () => {
  console.log(`[preview-host] workspace: ${workspaceRoot}`);
  console.log(`[preview-host] listening on http://127.0.0.1:${port}`);
  console.log(`[preview-host] LLM adapter env: ${llmAdapter}`);
  console.log(`[preview-host] GET  /health`);
  console.log(`[preview-host] GET  /sessions`);
  console.log(
    `[preview-host] POST /sessions  { "repo": "local://demo-app" }`,
  );
  console.log(`[preview-host] DELETE /sessions/:id`);
  console.log(
    `[preview-host] POST /sessions/:id/agent/edit  { "message", "selected?" }`,
  );
  console.log(`[preview-host] GET  /sessions/:id/agent`);
  console.log(
    `[preview-host] POST /sessions/:id/agent/branch  { "branch" }`,
  );
  console.log(
    `[preview-host] POST /sessions/:id/agent/new-branch  { "name"? }`,
  );
  console.log(`[preview-host] GET  /sessions/:id/comments`);
  console.log(
    `[preview-host] POST /sessions/:id/comments  { "body", "path" }`,
  );
});

async function shutdown(signal: string) {
  console.log(`[preview-host] ${signal} — stopping sessions…`);
  const sessions = manager.list();
  await Promise.all(
    sessions
      .filter((s) => s.status === 'running' || s.status === 'starting')
      .map((s) => manager.stop(s.id)),
  );
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
