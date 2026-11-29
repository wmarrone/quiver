/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL: string
  readonly VITE_APP_VERSION?: string
  readonly VITE_APP_ENV?: string
  /** Exact origin of the Care app, where the presenter wall window lives. */
  readonly VITE_CARE_APP_ORIGIN?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
