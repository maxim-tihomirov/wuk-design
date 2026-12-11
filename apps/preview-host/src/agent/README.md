# Design Agent (in preview-host)

One Design Agent for MVP: chat messages become code edits in the preview worktree.

## Layout

| File | Role |
|---|---|
| `types.ts` | Adapter + draft-history types |
| `adapter.ts` | Resolves `WUK_DESIGN_LLM_ADAPTER` (default `mock`) |
| `mock-adapter.ts` | Deterministic local edits (no LLM secrets) |
| `git-branch.ts` | Create local `design/…` branch; commit via temp index (no checkout, no push) |
| `design-agent.ts` | Orchestrates propose → write files → branch/history |

## HTTP

- `POST /sessions/:id/agent/edit` — run one edit turn (`message` + optional `selected` DOM context)
- `GET /sessions/:id/agent` — branch + draft history for the shell sidebar

## Guarantees

- Branch created on **first** edit for that session
- Drafts stay **local** (no `git push`)
- Preview refresh is **HMR** from the supervised `ng serve`, not a redeploy
