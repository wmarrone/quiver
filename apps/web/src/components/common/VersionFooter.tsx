import { getAppEnv, getAppVersion } from '@/lib/env'

/**
 * Small fixed-position build version stamp. Renders on every page (including
 * auth screens) so anyone debugging "what's actually live?" has a single
 * always-visible answer. Values come from VITE_APP_VERSION / VITE_APP_ENV
 * which the deploy workflow bakes in at SPA build time.
 *
 * Color-coded by env so test vs prod are obvious at a glance:
 *   - dev   : neutral muted
 *   - test  : amber (build is mutable, last-commit-wins)
 *   - prod  : emerald (build is tag-immutable)
 */
export function VersionFooter() {
  const version = getAppVersion()
  const env = getAppEnv()

  const envClass =
    env === 'production' || env === 'prod'
      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
      : env === 'test'
        ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
        : 'bg-muted text-muted-foreground'

  return (
    <div
      data-slot="version-footer"
      className="pointer-events-none fixed bottom-2 right-2 z-50 flex select-none items-center gap-1 text-xs tabular-nums"
      aria-label={`Build ${version} (${env})`}
      title={`Build ${version} · env ${env}`}
    >
      <span className={`rounded px-1.5 py-0.5 ${envClass}`}>{env}</span>
      <span className="text-muted-foreground/70 bg-background/60 rounded px-1.5 py-0.5 backdrop-blur">
        {version}
      </span>
    </div>
  )
}
