import { getApiBaseUrl } from '@/lib/env'
import { Button } from '@quiver/core-ui/components/ui/button'
import { cn } from '@quiver/core-ui/lib/utils'
import type { SessionImpersonation } from '@quiver/types'
import { useQueryClient } from '@tanstack/react-query'
import { UserRound } from 'lucide-react'
import { useState } from 'react'

export function ImpersonationBanner({
  impersonation,
}: {
  impersonation: SessionImpersonation | null
}) {
  const qc = useQueryClient()
  const [pinned, setPinned] = useState(false)

  if (impersonation == null) {
    return null
  }

  return (
    <div
      role="status"
      data-pinned={pinned ? '' : undefined}
      className={cn(
        'group/impersonation fixed bottom-0 left-0 z-50 flex max-w-[min(92vw,48rem)] items-center gap-2 rounded-tr-md border border-b-0 border-l-0 border-amber-300 bg-amber-100 py-1.5 pl-3 text-sm text-amber-950 shadow-md dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100',
        'transition-transform duration-200 ease-out',
        // Collapsed: only the peeker tab is visible at the bottom-left edge.
        '-translate-x-[calc(100%-2.5rem)]',
        'data-pinned:translate-x-0 focus-within:translate-x-0 hover:translate-x-0',
      )}
      onMouseLeave={() => setPinned(false)}
    >
      <span className="min-w-0 flex-1 truncate">
        Viewing as <strong>{impersonation.actingAsEmail}</strong> (signed in as{' '}
        {impersonation.actorEmail})
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="shrink-0 border-amber-800/40 bg-white/80 dark:bg-black/20"
        onClick={async () => {
          const base = getApiBaseUrl()
          await fetch(`${base}/api/me/impersonate`, {
            method: 'DELETE',
            credentials: 'include',
          })
          await qc.invalidateQueries({ queryKey: ['session'] })
          await qc.invalidateQueries({ queryKey: ['featureAccess'] })
          window.location.assign('/admin/orgs')
        }}
      >
        Exit impersonation
      </Button>
      <button
        type="button"
        className="flex size-10 shrink-0 items-center justify-center rounded-tr-md text-amber-950 hover:bg-amber-200/60 dark:text-amber-100 dark:hover:bg-amber-900/40"
        aria-expanded={pinned}
        aria-label={`Viewing as ${impersonation.actingAsEmail}. Show or hide impersonation details.`}
        onClick={() => setPinned((prev) => !prev)}
      >
        <UserRound className="size-4" aria-hidden />
      </button>
    </div>
  )
}
