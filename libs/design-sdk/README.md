# `@wuk-design/design-sdk`

Thin Angular library for apps that embed into the WUK Design shell.

## Install (pilot app)

In this monorepo the path alias is `@wuk-design/design-sdk`.
Published package consumption for external app repos comes later.

## Usage

```ts
import { provideDesignHost } from '@wuk-design/design-sdk';

bootstrapApplication(App, {
  providers: [
    provideDesignHost({
      shellOrigin: 'http://localhost:4200',
      onSelect: (payload) => console.log(payload.path.cssPath),
    }),
  ],
});
```

Or call `enableDesignHost()` directly from `main.ts`.

## Select mode

When the shell posts `{ type: 'wuk:select-mode', enabled: true }`:

1. The preview shows a crosshair cursor and hover outline.
2. Click selects a node, locks the outline, and posts `{ type: 'wuk:select', payload }` with a CSS path (`payload.path.cssPath`) to the parent shell.

## Readonly comments

When the shell posts `{ type: 'wuk:comments', comments: ReadonlyComment[] }`:

1. Markers are placed on nodes matching each comment’s `path.cssPath`.
2. Hover a marker to read the note. There is **no** threaded review or approve in-app.

Comments are owned by the shell / preview-host (persisted per session + design branch). The SDK only renders them.

## Scope (MVP)

| Hook | Status |
|---|---|
| `enableDesignHost` / `provideDesignHost` | postMessage bridge |
| DOM select / CSS path + hover highlight | Implemented |
| Readonly comment markers (path-anchored) | Implemented |
| UI-kit component mapping | Out of MVP scope |

## TODO

- Stronger path strategies (Angular component trees / Taiga kit)
- Harden postMessage origin checks for production
