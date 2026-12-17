# WUK Design

Live-design shell over a **real** application preview. Designers and developers edit against an HMR `ng serve` of the target app — not a separate canvas. Changes land as code in the app repo; review happens via merge request.

This repository is an **Nx** monorepo (Nx 24 + **Angular 22**) for the WUK Design platform.

## Architecture

```
apps/shell              Angular app — preview iframe, chat → Design Agent, MR button, branches/history overlay
apps/preview-host       Plain Node (@nx/node, not Nest) — owns worktrees + `ng serve` / HMR + Design Agent
apps/demo-app           In-repo Angular fixture for local HMR demos (design.config + design-sdk)
libs/design-sdk         Angular library — provideDesignHost / enableDesignHost, DOM select/path, comments
examples/design-config  design.config JSON Schema + example for app repos
```

**Why plain Node for preview-host?** It is an infra process (worktree + spawn `ng serve` + agent file edits). A thin HTTP API does not need Nest yet; Nest remains optional if the API grows. See `apps/preview-host/README.md`.

**Locked decisions**

- Shell wraps / embeds the live preview URL.
- Preview process (`ng serve` + HMR) is hosted by **preview-host**, not by the Design Agent.
- The **single** Design Agent only edits files in the worktree; HMR refreshes the preview.
- Apps integrate via a thin SDK + `design.config`.
- Design branch is created on **first edit**; drafts stay off-remote until the explicit **Create MR** action.

## Requirements

- **Node.js `^22.22.3` || `^24.15.0` || `≥26`** (matches Angular 22; see `.nvmrc`)
- npm 10+

> **Local serve tip:** On Node 20 (and other versions below 22.22.3), `nx serve shell` / `nx serve demo-app` crash with `require() of ES Module …/listr2/… not supported`. That comes from `@angular/build` loading ESM-only `listr2` via CommonJS. Upgrade Node (e.g. `nvm install` / `nvm use` with the repo `.nvmrc`), then reinstall if needed (`rm -rf node_modules && npm install`). Preview-host itself is plain `tsx` and does not hit `listr2`, but the Angular apps it supervises do.

## Install

```bash
# optional with nvm:
# nvm install && nvm use
npm install
```

## Run locally (live preview + HMR)

Terminal A — preview host (starts / supervises `nx serve` for the target app + Design Agent API):

```bash
npm run dev:preview-host
# equivalent: npx nx serve preview-host
# → http://127.0.0.1:8787
```

Terminal B — Angular shell UI:

```bash
npm run dev:shell
# equivalent: npx nx serve shell
# → http://127.0.0.1:4200
```

Open **http://127.0.0.1:4200**. The shell health-checks preview-host and creates a session for `local://demo-app`. Preview-host reads `apps/demo-app/design.config.json`, allocates a port (default **4300**), runs `npx nx serve demo-app`, and returns the live `previewUrl`. The shell embeds that URL in the iframe and shows connection status in the preview chrome (**Live** / **Connecting** / **Disconnected** / **Session error**). If preview-host is down or the session fails, the embed stage shows a recovery panel with **Connect preview** / **Reconnect** / **Retry session**.

### Point the shell at another app

The shell opens `local://demo-app` by default. Override with a `repo` query param
(any form preview-host's `resolveAppPath` accepts, e.g. an absolute path):

```
http://127.0.0.1:4200/?repo=/abs/path/to/app
```

### Demo HMR (manual file edit)

1. With both processes running and the shell showing the demo-app preview.
2. Edit `apps/demo-app/src/app/app.ts` — change the `headline` string — and save.
3. The iframe updates via Angular HMR without a full redeploy.

### Demo DOM select → chat

1. With shell + preview-host running and the demo-app iframe live.
2. Click **Select** in the top bar (label becomes **Select · on**).
3. Hover elements in the preview — they outline; click one (e.g. the headline or a button).
4. The chat panel shows a **Target** chip with the CSS path.

### Demo chat → Design Agent → HMR

1. With shell + preview-host running and the demo-app iframe live.
2. (Optional) Select a target node as above.
3. In chat, send e.g. `Change headline to Design Agent works`.
4. Preview-host’s Design Agent (default **mock** LLM adapter) edits `apps/demo-app` in the session worktree, creates a **local** `design/…` branch on first edit (no push), and records draft history in the **Branches** overlay.
5. The iframe updates via HMR from the same `ng serve` process.

### Demo branches & history overlay

The branches/history UI is an **overlay** over the live preview (not a permanent dashboard column).

1. With shell + preview-host running and status **Live**, click **Branches** in the top bar (overlay over the preview — not a permanent column).
2. Send a chat edit so a `design/…` branch appears with a draft history entry (expand a row for files / SHA / message).
3. Click **New branch** to create another local `design/…` from `main`, then send a different chat edit on it.
4. Click the earlier branch in the list — preview-host restores that tip into the worktree (HMR updates) and the History panel filters to that branch’s drafts.
5. Close via **Close**, backdrop click, or Escape; reopen from **Branches** or the preview chrome branch badge.

### Demo readonly DOM comments

Notes are path-anchored, shown as markers in the preview, and listed in the Branches overlay. There is **no** in-service approve / threaded review — design sign-off stays in the MR.

1. With shell + preview-host running and the demo-app iframe live.
2. Click **Select**, then click a node in the preview (e.g. the headline).
3. Open **Branches**, in the **Comments** panel type a short note and click **Add comment**.
4. A numbered marker appears on that node in the preview (hover to read). The overlay lists comments for the active design session/branch.
5. Comments persist locally under `.wuk-design/comments/` (gitignored) for the session + branch. Switching design branches reloads that branch’s comments into the iframe.

API:

```bash
# list comments for the active branch
curl -s "http://127.0.0.1:8787/sessions/$SESSION/comments" | jq .

# add a readonly comment anchored to a CSS path
curl -s -X POST "http://127.0.0.1:8787/sessions/$SESSION/comments" \
  -H 'content-type: application/json' \
  -d '{"body":"Tighten headline spacing","path":{"cssPath":"#hero-headline","tagName":"h1"}}' | jq .
```

### Demo Create MR (push then open PR)

Locked rules: drafts stay off-remote until this step; push runs **only** immediately before opening the MR; the shell **Create MR** button is explicit (not auto on edit); there is no in-service approval.

1. Complete a chat → edit so a local `design/…` branch exists (Branches overlay shows it as **local**).
2. (Optional) Open **Branches** and click another `design/…` branch to switch the active branch before MR.
3. Click **Create MR** in the top bar.
4. Preview-host pushes the active branch to `origin`, then opens a pull request against `main` (or `WUK_DESIGN_MR_BASE`).
5. The chat shows the MR URL; when a real push succeeds the browser also opens it.

**Auth for local demos (GitHub adapter, default):**

```bash
# recommended — identity must be able to push and open PRs
gh auth login

# or
export GITHUB_TOKEN=ghp_…   # needs repo / pull-request write; GH_TOKEN also accepted
```

If the token can push but cannot create PRs (common for restricted integration tokens), Create MR still pushes the branch and returns a GitHub **compare** URL so you can finish the MR in the browser.

Offline dry-run (no push, fake URL):

```bash
WUK_DESIGN_REMOTE_ADAPTER=mock npm run dev:preview-host
```

Forge backend is swappable via `WUK_DESIGN_REMOTE_ADAPTER` (`github` | `mock`) so another host can be added later without changing the shell button flow.

API equivalent:

```bash
# create session
SESSION=$(curl -s -X POST http://127.0.0.1:8787/sessions \
  -H 'content-type: application/json' \
  -d '{"repo":"local://demo-app"}' | jq -r .session.id)

# chat → agent edit (uses DOM path when provided)
curl -s -X POST "http://127.0.0.1:8787/sessions/$SESSION/agent/edit" \
  -H 'content-type: application/json' \
  -d '{"message":"Change headline to Design Agent works"}' | jq .

# draft history / branch state
curl -s "http://127.0.0.1:8787/sessions/$SESSION/agent" | jq .

# optional: switch active design branch before MR
curl -s -X POST "http://127.0.0.1:8787/sessions/$SESSION/agent/branch" \
  -H 'content-type: application/json' \
  -d '{"branch":"design/your-branch"}' | jq .

# push + create MR (explicit)
curl -s -X POST "http://127.0.0.1:8787/sessions/$SESSION/agent/create-mr" \
  -H 'content-type: application/json' \
  -d '{}' | jq .
```

### LLM adapter (mock default; z.ai optional)

Default adapter is **mock** (deterministic demo edits, no secrets — CI/local without keys keep working).

To use a real LLM via **z.ai** (OpenAI-compatible chat completions):

```bash
# Never commit or paste the key into chat/PRs — export locally only
export ZAI_API_KEY=…                 # or WUK_DESIGN_ZAI_API_KEY
export WUK_DESIGN_LLM_ADAPTER=zai
# optional:
# export WUK_DESIGN_ZAI_MODEL=glm-5.4
# export WUK_DESIGN_ZAI_BASE_URL=https://api.z.ai/api/paas/v4/
npm run dev:preview-host
```

| Variable | Default | Meaning |
|---|---|---|
| `WUK_DESIGN_LLM_ADAPTER` | `mock` | `mock` \| `zai` \| `openai-compatible` |
| `ZAI_API_KEY` / `WUK_DESIGN_ZAI_API_KEY` | — | Bearer API key for z.ai |
| `WUK_DESIGN_ZAI_BASE_URL` / `ZAI_BASE_URL` | `https://api.z.ai/api/paas/v4/` | OpenAI-compatible base URL |
| `WUK_DESIGN_ZAI_MODEL` / `ZAI_MODEL` | `glm-5.4` | Chat model |

If `WUK_DESIGN_LLM_ADAPTER=zai` but no API key is set, preview-host falls back to **mock**. The Design Agent orchestration stays the same either way (chat + optional DOM select → file edits → HMR).

## Build

```bash
npm run build
# equivalent: npx nx run-many -t build -p shell,design-sdk,preview-host,demo-app
```

## App integration (pilot, later)

1. Add `design.config` from `examples/design-config/`.
2. Depend on `@wuk-design/design-sdk` and call `provideDesignHost()` / `enableDesignHost()` at bootstrap.
3. Point preview-host at the app path (local today; remote clone/worktree next).

## Out of scope in this milestone

- Remote git clone + worktree for external pilot repos
- Full design-mode data-layer mock framework (OQ-1 locked as direction only — not implemented yet)
- In-service threaded comment / approve workflow (comments stay readonly)

## License

UNLICENSED — internal.
