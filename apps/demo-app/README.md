# `demo-app`

Minimal in-repo Angular fixture used by **preview-host** to demonstrate real `ng serve` + HMR without an external pilot repository.

## Role

- Target of `POST /sessions` with `repo: "local://demo-app"` (or `apps/demo-app`).
- Ships a `design.config.json` that preview-host reads for serve command / port.
- Includes `@wuk-design/design-sdk` so the shell iframe bridge can report ready / select.

## Manual serve (without preview-host)

```bash
npx nx serve demo-app
# → http://127.0.0.1:4300
```

Prefer starting it through preview-host so the shell can attach the live URL.
