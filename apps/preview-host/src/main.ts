#!/usr/bin/env tsx
// @nx-target-name: serve
import { createPreviewHostServer } from './http';

const port = Number(process.env['PORT'] ?? 8787);

const server = createPreviewHostServer();
server.listen(port, () => {
  console.log(`[preview-host] listening on http://127.0.0.1:${port}`);
  console.log(`[preview-host] GET  /health`);
  console.log(`[preview-host] GET  /sessions`);
  console.log(`[preview-host] POST /sessions  { "repo": "<url-or-path>" }`);
  console.log(`[preview-host] DELETE /sessions/:id`);
});
