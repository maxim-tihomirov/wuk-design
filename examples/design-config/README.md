# `design.config` examples

Every application integrated with WUK Design keeps a **`design.config`** at the repo root (locked for MVP).

| File | Purpose |
|---|---|
| `design.config.schema.json` | JSON Schema for the config |
| `design.config.example.json` | Example for an Angular + Taiga pilot app |

## Usage in an app repo

1. Copy `design.config.example.json` → `design.config.json` (or `design.config`) at the app root.
2. Depend on `@wuk-design/design-sdk` and call `provideDesignHost()` (or `enableDesignHost()`) from the bootstrap entry listed in `sdk.entry`.
3. Ensure `preview.command` matches how the team runs local serve (`ng serve` + HMR).

The **preview-host** service will eventually read this file when spawning the worktree preview. The **shell** does not replace the app’s own production deploy.
