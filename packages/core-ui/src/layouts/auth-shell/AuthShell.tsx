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
  /**
   * When true, shows the “Lead with Care.” brand lockup on the Night panel (lg+).
   * Treatment is owned here so every auth screen stays consistent.
   */
  tagline?: boolean
}

/**
 * Two-column branded chrome for unauthenticated flows: form column + Night
 * panel with the Lead with Care. lockup and mist logomark texture (lg+).
 */
export function AuthShell({ children, homeHref = '/', contentClassName, tagline }: AuthShellProps) {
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
      <main className="bg-background flex flex-col gap-4 p-6 md:p-10">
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
      </main>

      <div className="bg-night relative hidden overflow-hidden lg:block">
        {/* Night field with a deepened top-left corner. The dark end is mixed
            from --night itself rather than a literal hex, so the panel stays
            on-palette if Nightfall ever moves. */}
        <div className="absolute inset-0 bg-[linear-gradient(135deg,color-mix(in_oklab,var(--night)_70%,black)_0%,var(--night)_100%)]" />
        {/* Logomark as texture: oversized, bottom-right, low contrast — ground,
            not a second logo. The stacked lockup carries the message. */}
        <div
          aria-hidden
          className="text-night-mist absolute bottom-[-8%] right-[-6%] w-[78%] opacity-[0.13] [&>svg]:h-auto [&>svg]:w-full"
          dangerouslySetInnerHTML={{ __html: aaLogomark }}
        />
        {tagline ? (
          <div className="relative flex h-full flex-col justify-center px-12 xl:px-16">
            <BrandTaglineLockup />
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** Clinic-wall lockup: stacked Jost — regular “Lead with”, semibold gold “Care.” */
function BrandTaglineLockup() {
  return (
    <p className="font-heading text-[clamp(2.75rem,7vw,5.25rem)] leading-[0.95] tracking-tight">
      <span className="block font-normal text-white">Lead</span>
      <span className="block font-normal text-white">with</span>
      <span className="text-gold block font-semibold">Care.</span>
    </p>
  )
}
