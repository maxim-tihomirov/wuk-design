# WUK Design

Live-design shell over a **real** application preview. Designers and developers edit against an HMR `ng serve` of the target app — not a separate canvas. Changes land as code in the app repo; review happens via merge request.

See the product/engineering MVP spec in the project store (`docs/mvp-spec.md`). This repository is the **platform** monorepo (shell, preview-host, design-sdk).

## Architecture (scaffold)

```
apps/shell              Web UI — preview iframe, chat placeholder, MR button, overlay chrome
services/preview-host   Node service — owns worktrees + `ng serve` / HMR (not the Design Agent)
packages/design-sdk     Thin Angular-oriented SDK — enableDesignHost, DOM select/path, comments
examples/design-config  design.config JSON Schema + example for app repos
```

**Locked decisions reflected here**

- Shell wraps / embeds the live preview URL.
- Preview process (`ng serve` + HMR) is hosted by **preview-host**, not by the Design Agent.
- Apps integrate via a thin SDK + `design.config`.
- One Design Agent later (not in this PR).
- Drafts stay off-remote until the explicit **Create MR** action.

## Requirements

- Node.js ≥ 20
- npm 10+ (workspaces)

## Install

```bash
npm install
```

## Run locally

Terminal A — preview host (API stub; clone/`ng serve` still TODO):

```bash
npm run dev:preview-host
# http://127.0.0.1:8787
```

Terminal B — shell UI:

```bash
npm run dev:shell
# http://127.0.0.1:5173
```

In the shell, use **Attach preview** to create a stub session against preview-host. The returned `previewUrl` is a placeholder until real worktree + `ng serve` orchestration lands (documented in `services/preview-host/README.md`).

Optional env for the shell:

```bash
VITE_PREVIEW_HOST_URL=http://127.0.0.1:8787 npm run dev:shell
```

## Build / typecheck

```bash
npm run build
npm run typecheck
```

## App integration (pilot, later)

1. Add `design.config` from `examples/design-config/`.
2. Depend on `@wuk-design/design-sdk` and call `enableDesignHost()` at bootstrap.
3. Point preview-host at the app repo so it can worktree + `ng serve`.

## Out of scope in this scaffold

- Full Design Agent (chat → code)
- Push / Create MR implementation
- Pilot app wiring
- Auth / backend mocks (open questions in the MVP spec)

## License

UNLICENSED — internal.
