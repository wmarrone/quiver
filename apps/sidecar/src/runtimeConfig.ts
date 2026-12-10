import type { SidecarTarget } from './targets.js'

declare const __SIDECAR_TARGET__: SidecarTarget | undefined
declare const __SUNO_APP_ORIGIN__: string | undefined
declare const __SUNO_PATH_PREFIX__: string | undefined
declare const __ARROW_API_ORIGIN__: string | undefined
declare const __ARROW_SIGN_IN_URL__: string | undefined

/**
 * Compile-time constants injected by esbuild per build channel.
 * Synthetic non-live defaults apply only when source modules run directly under Vitest.
 */
export const SIDECAR_TARGET: SidecarTarget =
  typeof __SIDECAR_TARGET__ === 'string' ? __SIDECAR_TARGET__ : 'dev'

export const SUNO_APP_ORIGIN: string =
  typeof __SUNO_APP_ORIGIN__ === 'string' ? __SUNO_APP_ORIGIN__ : 'https://suno.example.test'

export const SUNO_PATH_PREFIX: string =
  typeof __SUNO_PATH_PREFIX__ === 'string' ? __SUNO_PATH_PREFIX__ : ''

export const ARROW_API_ORIGIN: string =
  typeof __ARROW_API_ORIGIN__ === 'string'
    ? __ARROW_API_ORIGIN__
    : 'https://api.quiver.example.test'

export const ARROW_SIGN_IN_URL: string =
  typeof __ARROW_SIGN_IN_URL__ === 'string'
    ? __ARROW_SIGN_IN_URL__
    : 'https://app.quiver.example.test/auth/initiate'

/** Runtime source of truth for Arrow web origin, derived from the build-defined sign-in URL. */
export const ARROW_WEB_ORIGIN: string = new URL(ARROW_SIGN_IN_URL).origin
