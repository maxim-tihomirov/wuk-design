# `preview-host`

Node service (plain Node + `node:http`, **not Nest**) that **owns** live previews for WUK Design.

## Why plain Node (not Nest)

Preview-host is an infrastructure process: path resolution + spawn/`ng serve` supervision.
A thin HTTP surface (`/health`, `/sessions`) does not need Nest DI or controllers yet.
Keeping it a plain `@nx/node` app (framework=`none`, esbuild + tsx serve) stays minimal and practical.
Nest remains an option later if the API grows.

## Role (locked)

Per MVP spec §8 / §5:

1. Resolve a target app path (local today; clone/worktree later).
2. Read **`design.config`** for the serve command / port / cwd.
3. Start and keep **`ng serve` / `nx serve`** (HMR) for that app.
4. Host the **single Design Agent**: chat → file edits in the worktree; create a **local** design branch on first edit; keep draft history. **Never push** here (Create MR is WD-11).
5. The agent does **not** host the preview process — HMR comes from the supervised serve.
6. The shell embeds the returned `previewUrl` in an iframe.

CI / static redeploy is **not** the primary feedback loop.

### Design Agent API

```
POST /sessions/:id/agent/edit
  { "message": "Change headline to …", "selected": { … }? }
  → { change, branch, branchCreated, history, reply, session, agent }

GET /sessions/:id/agent
  → { session, agent: { branch, history, branches } }
```

LLM backend is swappable (`WUK_DESIGN_LLM_ADAPTER`, default `mock`). The mock adapter applies deterministic edits to the demo-app fixture so local demos work without secrets.

## Flow (implemented for local paths)

```
POST /sessions { "repo": "local://demo-app" }
  → resolve apps/demo-app under the Nx workspace
  → read design.config.json
  → allocate a free port (default from config, e.g. 4300)
  → spawn: npx nx serve demo-app --host 0.0.0.0 --port <p>
  → poll readyUrl until HTTP responds
  → return { session: { id, previewUrl, worktreePath, status: "running" } }

Edit files under worktreePath
  → Angular HMR refreshes the iframe

DELETE /sessions/:id
  → SIGTERM the serve process group
```

Repeated `POST /sessions` for the **same app path** reuses the running session (Nx only allows one `serve` per project). Concurrent creates for the same path are coalesced.

### `repo` forms

| Value | Meaning |
|---|---|
| `local://demo-app` | `<workspace>/apps/demo-app` |
| `demo-app` | same, if `apps/demo-app` exists |
| `apps/demo-app` | relative to workspace root |
| absolute path | used as-is |
| `https://…` git URL | **not yet** — returns an error |

## Status

| Piece | Status |
|---|---|
| HTTP API (`/health`, `/sessions`) | Done |
| Session records + CORS | Done |
| Local path + `design.config` | Done |
| Spawn / supervise `nx serve` / `ng serve` | Done (in-repo `demo-app`) |
| Design Agent edit loop (mock adapter + history) | Done (local branch, no push) |
| Remote clone / git worktree | TODO |
| Push + Create MR | TODO (WD-11) |
| Graceful shutdown of children | Done |

## Run locally

From the monorepo root:

```bash
npx nx serve preview-host
# → http://127.0.0.1:8787
```

Create a live session against the fixture:

```bash
curl -s -X POST http://127.0.0.1:8787/sessions \
  -H 'content-type: application/json' \
  -d '{"repo":"local://demo-app"}'
```

Then open the returned `previewUrl` (typically `http://127.0.0.1:4300`) or use the shell at `:4200`.

## Environment

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8787` | HTTP listen port |
| `WUK_DESIGN_LLM_ADAPTER` | `mock` | Design Agent LLM adapter id (`mock` for local/dev) |
