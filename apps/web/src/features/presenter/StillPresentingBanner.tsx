import { Link, useLocation } from 'react-router-dom'
import { Button } from '@quiver/core-ui/components/ui/button'
import { usePresenterOptional } from './PresenterProvider'
import { resolvePresenterReturnPath } from './presenterRuntime'
import { presenterViewPath } from './presenterSettings'

/**
 * Shown on every page while a display session is open. Off the presenter view (or the session's
 * Arrow Care visit workspace when enabled) it reminds the provider that a screen may still be on
 * the wall and offers one step back or an end (AC-41, QVR-268-AC4d). On any page it carries the
 * inactivity warning (AC-55), because the provider may be working on the chart while the screen
 * stays live.
 */
export function StillPresentingBanner() {
  const p = usePresenterOptional()
  const { pathname } = useLocation()
  const session = p?.session
  if (p == null || session == null) return null

  const legacyPath = presenterViewPath(session.patientSlug)
  const returnPath = resolvePresenterReturnPath(session, legacyPath)
  const onView = pathname === legacyPath || pathname === returnPath
  const returnLabel =
    returnPath === legacyPath ? 'Return to presenter view' : 'Return to visit workspace'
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
            <Link to={returnPath}>{returnLabel}</Link>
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
