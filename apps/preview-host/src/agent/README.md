# Design Agent (in preview-host)

One Design Agent for MVP: chat messages become code edits in the preview worktree.

## Layout

| File | Role |
|---|---|
| `types.ts` | Adapter + draft-history + Create MR types |
| `adapter.ts` | Resolves `WUK_DESIGN_LLM_ADAPTER` (default `mock`; `zai` when key present) |
| `mock-adapter.ts` | Deterministic local edits (no LLM secrets) |
| `zai-adapter.ts` | z.ai OpenAI-compatible chat completions → file edits |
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

## LLM adapters

| `WUK_DESIGN_LLM_ADAPTER` | Behavior |
|---|---|
| `mock` (default) | Deterministic local edits; no secrets |
| `zai` / `openai-compatible` | z.ai chat completions (`POST …/chat/completions`) |

**z.ai env (never commit keys):**

| Variable | Default | Meaning |
|---|---|---|
| `ZAI_API_KEY` or `WUK_DESIGN_ZAI_API_KEY` | — | Bearer API key (required for `zai`) |
| `WUK_DESIGN_ZAI_BASE_URL` / `ZAI_BASE_URL` | `https://api.z.ai/api/paas/v4/` | OpenAI-compatible base URL |
| `WUK_DESIGN_ZAI_MODEL` / `ZAI_MODEL` | `glm-5.4` | Chat model id |

If `zai` is selected but no API key is set, preview-host **falls back to mock** so CI/local demos keep working.

```bash
export ZAI_API_KEY=…   # from your z.ai console — do not paste into chat/PRs
export WUK_DESIGN_LLM_ADAPTER=zai
# optional:
# export WUK_DESIGN_ZAI_MODEL=glm-5.4
# export WUK_DESIGN_ZAI_BASE_URL=https://api.z.ai/api/paas/v4/
npm run dev:preview-host
```

## Remote auth (GitHub)

Default adapter: `WUK_DESIGN_REMOTE_ADAPTER=github`

- Prefer authenticated `gh` (`gh auth login`, or a hosted token).
- Or set `GITHUB_TOKEN` / `GH_TOKEN` with `repo` scope (REST fallback).
- Offline dry-run: `WUK_DESIGN_REMOTE_ADAPTER=mock` (no push, fake MR URL).
- Optional base override: `WUK_DESIGN_MR_BASE` (default `main`).
