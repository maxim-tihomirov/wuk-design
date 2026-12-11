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
4. Host the **single Design Agent**: chat → file edits in the worktree; create a **local** design branch on first edit; keep draft history. Push happens **only** on explicit Create MR (swappable remote adapter).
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

POST /sessions/:id/agent/branch
  { "branch": "design/…" }
  → { branch, reply, materialized?, agent, session }
  # Restores the app worktree from the branch tip (no HEAD checkout) so HMR reflects it.

POST /sessions/:id/agent/new-branch
  { "name"? }
  → { branch, created, materialized, reply, agent, session }
  # Creates a fresh local design/* from the MR base and makes it active.

POST /sessions/:id/agent/create-mr
  { "title"?, "body"?, "base"? }
  → { branch, base, mrUrl, pushed, adapterId, reply, agent, session }

GET /sessions/:id/comments
  → { comments, branch }   # active design branch (or null before first edit)

POST /sessions/:id/comments
  { "body": "…", "path": { "cssPath": "…" }, "author"? }
  → { comment, comments, branch }
```

Readonly comments are persisted under `<workspace>/.wuk-design/comments/<sessionId>.json` (gitignored), keyed by session + design branch. No threaded review / approve — shell + design-sdk only place/view markers.

LLM backend is swappable (`WUK_DESIGN_LLM_ADAPTER`, default `mock`). The mock adapter applies deterministic edits to the demo-app fixture so local demos work without secrets. Set `WUK_DESIGN_LLM_ADAPTER=zai` with `ZAI_API_KEY` (or `WUK_DESIGN_ZAI_API_KEY`) for real LLM edits via z.ai’s OpenAI-compatible API; missing key falls back to mock.

Remote/forge backend is also swappable (`WUK_DESIGN_REMOTE_ADAPTER`, default `github`). Create MR pushes the active `design/…` branch and opens a pull request against `main` (or `WUK_DESIGN_MR_BASE`).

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
| Design Agent edit loop (mock + z.ai adapters + history) | Done (local branch until Create MR; z.ai needs API key) |
| Branch list / switch / new-branch + worktree materialize | Done (shell overlay) |
| Readonly DOM comments (session/branch JSON store) | Done |
| Remote clone / git worktree | TODO |
| Push + Create MR (GitHub adapter + mock) | Done (explicit button only) |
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
| `WUK_DESIGN_LLM_ADAPTER` | `mock` | Design Agent LLM adapter (`mock`, `zai`, or `openai-compatible`) |
| `ZAI_API_KEY` / `WUK_DESIGN_ZAI_API_KEY` | — | z.ai Bearer API key (required when adapter=`zai`; never commit) |
| `WUK_DESIGN_ZAI_BASE_URL` / `ZAI_BASE_URL` | `https://api.z.ai/api/paas/v4/` | OpenAI-compatible z.ai base URL |
| `WUK_DESIGN_ZAI_MODEL` / `ZAI_MODEL` | `glm-5.4` | z.ai chat model |
| `WUK_DESIGN_REMOTE_ADAPTER` | `github` | Forge adapter for Create MR (`github` or `mock`) |
| `WUK_DESIGN_MR_BASE` | `main` | Base branch for opened MRs |
| `GITHUB_TOKEN` / `GH_TOKEN` | — | Optional; used when `gh` auth is unavailable |

### Real LLM via z.ai (optional)

```bash
export ZAI_API_KEY=…                 # from z.ai console — do not paste into git/chat
export WUK_DESIGN_LLM_ADAPTER=zai
# optional overrides:
# export WUK_DESIGN_ZAI_MODEL=glm-5.4
# export WUK_DESIGN_ZAI_BASE_URL=https://api.z.ai/api/paas/v4/
npm run dev:preview-host
```

Without a key, `zai` falls back to the mock adapter so CI and offline demos still run.

### GitHub auth for local Create MR demos

1. `gh auth login` (recommended; identity must push + open PRs), **or**
2. export `GITHUB_TOKEN` / `GH_TOKEN` with pull-request write (classic `repo` scope), **or**
3. `WUK_DESIGN_REMOTE_ADAPTER=mock` for an offline dry-run (no push).

If push succeeds but PR create is denied (HTTP 403 / integration token), the adapter returns a compare URL for the pushed branch instead of failing the whole Create MR action.
