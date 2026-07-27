import { type ReactNode } from 'react'
import { cn } from '@quiver/core-ui/lib/utils'
import aaLogoWide from '../../assets/brand/AA-Logo-Wide.svg?raw'
import aaLogomark from '../../assets/brand/AA-Logomark.svg?raw'

export interface AuthShellProps {
  children: ReactNode
  /** Href for the brand wordmark. Defaults to `/`. Pass `null` for a non-link mark. */
  homeHref?: string | null
  /** Classes on the centered content column (defaults to `w-full max-w-sm`). */
  contentClassName?: string
}

/**
 * Two-column branded chrome for unauthenticated flows: form column + Night
 * panel with a mist logomark texture (lg+).
 */
export function AuthShell({ children, homeHref = '/', contentClassName }: AuthShellProps) {
  const brandMark = (
    <span
      role="img"
      aria-hidden={homeHref != null}
      aria-label={homeHref == null ? 'Arrow Audiology' : undefined}
      className="inline-block [&>svg]:h-8 [&>svg]:w-auto"
      dangerouslySetInnerHTML={{ __html: aaLogoWide }}
    />
  )

  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <div className="bg-background flex flex-col gap-4 p-6 md:p-10">
        <div className="flex justify-center gap-2 md:justify-start">
          {homeHref != null ? (
            <a
              href={homeHref}
              className="text-night flex items-center gap-2 font-medium"
              aria-label="Arrow Audiology"
            >
              {brandMark}
            </a>
          ) : (
            <div className="text-night flex items-center gap-2 font-medium">{brandMark}</div>
          )}
        </div>
        <div className="flex flex-1 items-center justify-center">
          <div className={cn('w-full max-w-sm', contentClassName)}>{children}</div>
        </div>
      </div>

      <div className="bg-night relative hidden overflow-hidden lg:block">
        {/* Deepened end derived from Nightfall itself rather than the retired
            Nightfall Dark, so the hero stays on-palette if --night ever moves. */}
        <div className="absolute inset-0 bg-[linear-gradient(135deg,color-mix(in_oklab,var(--night)_70%,black)_0%,var(--night)_100%)]" />
        {/* Logomark as texture: oversized, Mist, running off the bottom-right.
            A deliberate partial view — the guide's don't-crop rule governs the
            mark used as identity, and here the wordmark on the left carries that. */}
        <div
          aria-hidden
          className="text-night-mist absolute bottom-[4%] right-[3%] w-[62%] opacity-[0.14] [&>svg]:h-auto [&>svg]:w-full"
          dangerouslySetInnerHTML={{ __html: aaLogomark }}
        />
      </div>
    </div>
  )
}
