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

## Scope (MVP)

| Hook | Status |
|---|---|
| `enableDesignHost` / `provideDesignHost` | postMessage bridge |
| DOM select / CSS path + hover highlight | Implemented |
| Readonly comment hooks | In-memory stubs |
| UI-kit component mapping | Out of MVP scope |

## TODO

- Overlay markers for readonly comments in the preview DOM
- Stronger path strategies (Angular component trees / Taiga kit)
- Harden postMessage origin checks for production
