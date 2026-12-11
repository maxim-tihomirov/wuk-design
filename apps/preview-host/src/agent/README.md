# Design Agent (in preview-host)

One Design Agent for MVP: chat messages become code edits in the preview worktree.

## Layout

| File | Role |
|---|---|
| `types.ts` | Adapter + draft-history + Create MR types |
| `adapter.ts` | Resolves `WUK_DESIGN_LLM_ADAPTER` (default `mock`) |
| `mock-adapter.ts` | Deterministic local edits (no LLM secrets) |
| `git-branch.ts` | Local `design/…` branch helpers (temp-index commits; push only via remote adapter) |
| `remote/` | Swappable forge adapter (`github` / `mock`) for push + MR |
| `design-agent.ts` | Orchestrates propose → write files → branch/history → Create MR |

## HTTP

- `POST /sessions/:id/agent/edit` — run one edit turn (`message` + optional `selected` DOM context)
- `GET /sessions/:id/agent` — branch list + draft history for the shell overlay
- `POST /sessions/:id/agent/branch` — `{ "branch": "design/…" }` switch active branch; materializes worktree from tip for HMR
- `POST /sessions/:id/agent/new-branch` — create a fresh local `design/…` from the MR base and activate it
- `POST /sessions/:id/agent/create-mr` — push active branch **then** open MR (explicit only)

## Guarantees

- Branch created on **first** edit for that session
- Drafts stay **local** until Create MR
- Push runs **only** immediately before opening the MR
- No in-service approval — review stays on the forge
- Preview refresh is **HMR** from the supervised `ng serve`, not a redeploy

## Remote auth (GitHub)

Default adapter: `WUK_DESIGN_REMOTE_ADAPTER=github`

- Prefer authenticated `gh` (`gh auth login`, or a hosted token).
- Or set `GITHUB_TOKEN` / `GH_TOKEN` with `repo` scope (REST fallback).
- Offline dry-run: `WUK_DESIGN_REMOTE_ADAPTER=mock` (no push, fake MR URL).
- Optional base override: `WUK_DESIGN_MR_BASE` (default `main`).
