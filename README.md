# WUK Design

Live-design shell over a **real** application preview. Designers and developers edit against an HMR `ng serve` of the target app — not a separate canvas. Changes land as code in the app repo; review happens via merge request.

This repository is an **Nx** monorepo (Nx 24 + **Angular 22**) for the WUK Design platform.

## Architecture

```
apps/shell              Angular app — preview iframe, chat placeholder, MR button, overlay chrome
apps/preview-host       Plain Node (@nx/node, not Nest) — owns worktrees + `ng serve` / HMR
apps/demo-app           In-repo Angular fixture for local HMR demos (design.config + design-sdk)
libs/design-sdk         Angular library — provideDesignHost / enableDesignHost, DOM select/path, comments
examples/design-config  design.config JSON Schema + example for app repos
```

**Why plain Node for preview-host?** It is an infra process (worktree + spawn `ng serve`). A thin `/health` + `/sessions` API does not need Nest yet; Nest remains optional if the API grows. See `apps/preview-host/README.md`.

**Locked decisions**

- Shell wraps / embeds the live preview URL.
- Preview process (`ng serve` + HMR) is hosted by **preview-host**, not by the Design Agent.
- Apps integrate via a thin SDK + `design.config`.
- One Design Agent later (not in this repo milestone).
- Drafts stay off-remote until the explicit **Create MR** action.

## Requirements

- Node.js ≥ 20
- npm 10+

## Install

```bash
npm install
```

## Run locally (live preview + HMR)

Terminal A — preview host (starts / supervises `nx serve` for the target app):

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

Open **http://127.0.0.1:4200**. The shell health-checks preview-host and creates a session for `local://demo-app`. Preview-host reads `apps/demo-app/design.config.json`, allocates a port (default **4300**), runs `npx nx serve demo-app`, and returns the live `previewUrl`. The shell embeds that URL in the iframe.

### Demo HMR

1. With both processes running and the shell showing the demo-app preview.
2. Edit `apps/demo-app/src/app/app.ts` — change the `headline` string — and save.
3. The iframe updates via Angular HMR without a full redeploy. Preview-host keeps the serve process; no Design Agent is involved yet.

### Demo DOM select → chat

1. With shell + preview-host running and the demo-app iframe live.
2. Click **Select** in the top bar (label becomes **Select · on**).
3. Hover elements in the preview — they outline; click one (e.g. the headline or a button).
4. The chat panel shows a **Target** chip with the CSS path. Type a message and **Send** — the outbound stub includes `{ text, selected }` (logged as a system line; Design Agent not wired yet).
5. Click **Select · on** again to leave select mode, or × on the chip to clear the target.

Optional API check:

```bash
curl -s -X POST http://127.0.0.1:8787/sessions \
  -H 'content-type: application/json' \
  -d '{"repo":"local://demo-app"}'
```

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

- Full Design Agent (chat → code)
- Push / Create MR implementation
- Remote git clone + worktree for external pilot repos
- Auth / backend mocks (open questions in the MVP spec)

## License

UNLICENSED — internal.
