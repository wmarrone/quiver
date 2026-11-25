/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string
  readonly VITE_APP_VERSION?: string
  readonly VITE_APP_ENV?: string
  /** Exact origin of the staff app. The presenter wall pairs only with it. */
  readonly VITE_STAFF_APP_ORIGIN?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
