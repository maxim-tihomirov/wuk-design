# WUK Design

Live-design shell over a **real** application preview. Designers and developers edit against an HMR `ng serve` of the target app — not a separate canvas. Changes land as code in the app repo; review happens via merge request.

This repository is an **Nx** monorepo (Nx 24 + **Angular 22**) for the WUK Design platform.

## Architecture

```
apps/shell              Angular app — preview iframe, chat placeholder, MR button, overlay chrome
apps/preview-host       Plain Node (@nx/node, not Nest) — owns worktrees + `ng serve` / HMR
libs/design-sdk         Angular library — provideDesignHost / enableDesignHost, DOM select/path, comments
examples/design-config  design.config JSON Schema + example for app repos
```

**Why plain Node for preview-host?** It is an infra process (worktree + spawn `ng serve`). A thin `/health` + `/sessions` API does not need Nest yet; Nest remains optional if the API grows. See `apps/preview-host/README.md`.

**Locked decisions**

- Shell wraps / embeds the live preview URL.
- Preview process (`ng serve` + HMR) is hosted by **preview-host**, not by the Design Agent.
- Apps integrate via a thin SDK + `design.config`.
- One Design Agent later (not in this scaffold).
- Drafts stay off-remote until the explicit **Create MR** action.

## Requirements

- Node.js ≥ 20
- npm 10+

## Install

```bash
npm install
```

## Run locally

Terminal A — preview host (API stub; clone/`ng serve` still TODO):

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

In the shell, use **Attach preview** to create a stub session against preview-host. The returned `previewUrl` is a placeholder until real worktree + `ng serve` orchestration lands (documented in `apps/preview-host/README.md`).

## Build

```bash
npm run build
# equivalent: npx nx run-many -t build -p shell,design-sdk,preview-host
```

## App integration (pilot, later)

1. Add `design.config` from `examples/design-config/`.
2. Depend on `@wuk-design/design-sdk` and call `provideDesignHost()` / `enableDesignHost()` at bootstrap.
3. Point preview-host at the app repo so it can worktree + `ng serve`.

## Out of scope in this scaffold

- Full Design Agent (chat → code)
- Push / Create MR implementation
- Pilot app wiring
- Auth / backend mocks (open questions in the MVP spec)

## License

UNLICENSED — internal.
