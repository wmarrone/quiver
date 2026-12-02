import { Button } from '@quiver/core-ui/components/ui/button'
import { cn } from '@quiver/core-ui/lib/utils'
import type { SessionImpersonation } from '@quiver/types'
import { useQueryClient } from '@tanstack/react-query'
import { UserRound } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { endPresenterSessionNow } from '@/features/presenter/presenterRuntime'
import { resetAllQueries } from '@/lib/resetAppState'
import { useApiClient } from '@/providers/ApiClientProvider'
import { ApiError } from '@quiver/api-client'

export function ImpersonationBanner({
  impersonation,
  orgName,
  phiElevated,
}: {
  impersonation: SessionImpersonation | null
  /** Current effective org name (or slug fallback) while impersonating or elevated. */
  orgName?: string
  /** PHI elevated above the graph (impersonation or operator cross-org grant). */
  phiElevated?: boolean
}) {
  const client = useApiClient()
  const qc = useQueryClient()
  const [pinned, setPinned] = useState(false)
  const [stopping, setStopping] = useState(false)

  const impersonating = impersonation != null
  if (!impersonating && phiElevated !== true) {
    return null
  }

  const orgSuffix =
    orgName != null && orgName.length > 0 ? (
      <>
        {' '}
        in <strong>{orgName}</strong>
      </>
    ) : null

  const ariaOrg = orgName != null && orgName.length > 0 ? ` in ${orgName}` : ''

  const label = impersonating
    ? `Viewing as ${impersonation.actingAsEmail}${ariaOrg}. PHI access is elevated. Show or hide details.`
    : `PHI access is elevated for this organization${ariaOrg}. Show or hide details.`

  return (
    <div
      role="status"
      data-pinned={pinned ? '' : undefined}
      className={cn(
        'group/impersonation border-warning-border bg-warning-tint text-warning-foreground fixed bottom-0 left-0 z-50 flex max-w-[min(92vw,48rem)] items-center gap-2 rounded-tr-md border border-b-0 border-l-0 py-1.5 pl-3 text-sm shadow-md',
        'transition-transform duration-200 ease-out',
        // Collapsed: only the peeker tab is visible at the bottom-left edge.
        '-translate-x-[calc(100%-2.5rem)]',
        'data-pinned:translate-x-0 focus-within:translate-x-0 hover:translate-x-0',
      )}
      onMouseLeave={() => setPinned(false)}
    >
      <span className="min-w-0 flex-1 truncate">
        {impersonating ? (
          <>
            Viewing as <strong>{impersonation.actingAsEmail}</strong>
            {orgSuffix} (signed in as {impersonation.actorEmail}). PHI access is elevated.
          </>
        ) : (
          <>
            PHI access is elevated for this organization
            {orgSuffix} via the platform cross-org grant.
          </>
        )}
      </span>
      {impersonating ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="border-warning-border bg-background/80 shrink-0"
          disabled={stopping}
          onClick={async () => {
            setStopping(true)
            try {
              // End first: once impersonation stops, the session's acting-as binding is gone.
              await endPresenterSessionNow('acting_as_change')
              await client.me.stopImpersonation()
              await resetAllQueries(qc, 'acting_as_change')
              window.location.assign('/admin/orgs')
            } catch (e) {
              const msg =
                e instanceof ApiError ? (e.detail ?? e.title) : 'Could not exit impersonation.'
              toast.error(msg)
              setStopping(false)
            }
          }}
        >
          {stopping ? 'Exiting…' : 'Exit impersonation'}
        </Button>
      ) : null}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="text-warning-foreground hover:bg-warning-border/30 size-10 shrink-0 rounded-bl-none rounded-tl-none rounded-tr-md"
        aria-expanded={pinned}
        aria-label={label}
        onClick={() => setPinned((prev) => !prev)}
      >
        <UserRound className="size-4" aria-hidden />
      </Button>
    </div>
  )
}
