import { getApiBaseUrl } from '@/lib/env'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@quiver/core-ui/components/ui/button'
import type { SessionImpersonation } from '@quiver/types'

export function ImpersonationBanner({
  impersonation,
}: {
  impersonation: SessionImpersonation | null
}) {
  const qc = useQueryClient()
  if (impersonation == null) {
    return null
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-300 bg-amber-100 px-4 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
      <span>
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
    </div>
  )
}
