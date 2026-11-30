/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_PREVIEW_HOST_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
