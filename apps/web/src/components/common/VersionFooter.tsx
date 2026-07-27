import { getAppEnv, getAppVersion } from '@/lib/env'
import { Badge } from '@quiver/core-ui/components/ui/badge'

/**
 * Small fixed-position build version stamp. Renders on every page (including
 * auth screens) so anyone debugging "what's actually live?" has a single
 * always-visible answer. Values come from VITE_APP_VERSION / VITE_APP_ENV
 * which the deploy workflow bakes in at SPA build time.
 *
 * Color-coded by env so test vs prod are obvious at a glance:
 *   - dev   : neutral muted (outline)
 *   - test  : warning (build is mutable, last-commit-wins)
 *   - prod  : success (build is tag-immutable)
 */
export function VersionFooter() {
  const version = getAppVersion()
  const env = getAppEnv()

  const envVariant =
    env === 'production' || env === 'prod' ? 'success' : env === 'test' ? 'warning' : 'outline'

  return (
    <div
      data-slot="version-footer"
      className="pointer-events-none fixed bottom-2 right-2 z-50 flex select-none items-center gap-1 text-xs tabular-nums"
      aria-label={`Build ${version} (${env})`}
      title={`Build ${version} · env ${env}`}
    >
      <Badge variant={envVariant} className="h-auto rounded px-1.5 py-0.5 font-normal">
        {env}
      </Badge>
      <span className="text-muted-foreground/70 bg-background/60 rounded px-1.5 py-0.5 backdrop-blur">
        {version}
      </span>
    </div>
  )
}
