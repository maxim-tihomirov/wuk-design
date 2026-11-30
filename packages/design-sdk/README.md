# `@wuk-design/design-sdk`

Thin Angular-oriented SDK for apps that embed into the WUK Design shell.

## Install (pilot app)

```bash
npm install @wuk-design/design-sdk
```

Add a `design.config` at the app repo root (see `/examples/design-config`).

## Usage

```ts
import { enableDesignHost } from '@wuk-design/design-sdk';

// e.g. in main.ts or APP_INITIALIZER
const host = enableDesignHost({
  shellOrigin: 'http://localhost:5173',
  onSelect: (payload) => console.log('selected', payload.path.cssPath),
});

// later
host.dispose();
```

## Scope (MVP stubs)

| Hook | Status |
|---|---|
| `enableDesignHost` | Stub + postMessage bridge |
| DOM select / CSS path | Implemented (basic) |
| Readonly comment hooks | In-memory stubs |
| UI-kit component mapping | Out of MVP scope |

## TODO

- Overlay markers for readonly comments in the preview DOM
- Stronger path strategies (Angular component trees / Taiga kit)
- Harden postMessage origin checks for production
