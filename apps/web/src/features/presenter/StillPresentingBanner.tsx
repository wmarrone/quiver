import { Link, useLocation } from 'react-router-dom'
import { Button } from '@quiver/core-ui/components/ui/button'
import { usePresenterOptional } from './PresenterProvider'
import { presenterViewPath } from './presenterSettings'

/**
 * Shown on every page while a display session is open. Off the presenter view it reminds the
 * provider that a screen may still be on the wall and offers one step back or an end (AC-41). On
 * any page it carries the inactivity warning (AC-55), because the provider may be working on the
 * chart while the screen stays live (AC-39).
 */
export function StillPresentingBanner() {
  const p = usePresenterOptional()
  const { pathname } = useLocation()
  const session = p?.session
  if (p == null || session == null) return null
  const viewPath = presenterViewPath(session.patientSlug)
  const onView = pathname === viewPath
  const warning = p.state.inactivityWarning
  if (onView && !warning) return null
  return (
    <div
      role="status"
      data-testid="still-presenting"
      className="border-warning-border bg-warning-tint text-warning-foreground fixed bottom-4 right-4 z-50 flex max-w-[min(92vw,34rem)] flex-col gap-2 rounded-md border px-3 py-2 text-sm shadow-md"
    >
      {warning ? (
        <div className="flex flex-wrap items-center gap-2" data-testid="inactivity-warning">
          <span className="min-w-0 flex-1">
            <strong>Still presenting?</strong> The display will end soon because there has been no
            activity in Quiver.
          </span>
          <Button type="button" size="sm" variant="outline" onClick={p.noteActivity}>
            Keep presenting
          </Button>
        </div>
      ) : null}
      {onView ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1">A patient display session is open.</span>
          <Button asChild size="sm" variant="outline">
            <Link to={viewPath}>Return to presenter view</Link>
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => void p.endSession()}>
            End
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            onClick={() => void p.closeDisplay()}
          >
            End and close display
          </Button>
        </div>
      )}
    </div>
  )
}
