# `preview-host`

Node service (plain Node + `node:http`, **not Nest**) that **owns** live previews for WUK Design.

## Why plain Node (not Nest)

Preview-host is an infrastructure process: clone/worktree + spawn/`ng serve` supervision.
A thin HTTP surface (`/health`, `/sessions`) does not need Nest DI or controllers yet.
Keeping it a plain `@nx/node` app (framework=`none`, esbuild + tsx serve) stays minimal and practical.
Nest remains an option later if the API grows.

## Role (locked)

Per MVP spec §8:

1. This service clones / creates a **git worktree** of the target app.
2. It starts and keeps **`ng serve`** (HMR) for that worktree.
3. The Design Agent only **edits files** in the worktree — it does **not** host the preview process.
4. The shell embeds the returned `previewUrl` in an iframe.

CI / static redeploy is **not** the primary feedback loop.

## Intended flow (full implementation)

```
POST /sessions { repo, branch? }
  → ensure bare clone or reuse cache
  → git worktree add .worktrees/<sessionId> <branch>
  → read design.config (serve command, port hints)
  → spawn: ng serve --host 0.0.0.0 --port <p>
  → wait until ready
  → return { session: { id, previewUrl, worktreePath, status } }

Agent edits files under worktreePath
  → Angular HMR refreshes the iframe

DELETE /sessions/:id
  → kill ng serve child
  → optionally prune worktree
```

## Current scaffold status

| Piece | Status |
|---|---|
| HTTP API (`/health`, `/sessions`) | Stub implemented |
| Session records + CORS | Stub implemented |
| Clone / worktree | TODO |
| Spawn / supervise `ng serve` | TODO (returns placeholder `previewUrl`) |
| Read `design.config` | TODO |

## Run locally

From the monorepo root:

```bash
npx nx serve preview-host
# → http://127.0.0.1:8787
```

Create a stub session:

```bash
curl -s -X POST http://127.0.0.1:8787/sessions \
  -H 'content-type: application/json' \
  -d '{"repo":"https://github.com/example/pilot-app.git"}'
```

## Environment

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8787` | HTTP listen port |
