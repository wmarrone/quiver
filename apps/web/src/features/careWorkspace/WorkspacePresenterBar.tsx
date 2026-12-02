import { Link } from 'react-router-dom'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { usePresenter } from '@/features/presenter'
import { visitWorkspacePath } from '@/features/presenter/presenterSettings'
import { useOrgContext } from '@/hooks/useOrgContext'

export interface WorkspacePresenterBarProps {
  patientSlug: string
  visitSlug: string
}

/**
 * Embedded presenter control strip on the Arrow Care visit workspace (QVR-268-AC4a-d).
 * Calls `usePresenter()` directly — starting stays on the workspace URL, quick-show works at any
 * step, and a session open for another visit offers a link plus same-patient switch.
 */
export function WorkspacePresenterBar({ patientSlug, visitSlug }: WorkspacePresenterBarProps) {
  const presenter = usePresenter()
  const { xOrgContext } = useOrgContext()
  const active = presenter.session

  if (active == null) {
    if (presenter.screens.length === 0) return null
    const err = presenter.startError
    return (
      <section
        aria-label="Patient display controls"
        className="flex flex-col gap-2 rounded-md border p-3"
        data-testid="workspace-presenter-bar"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-muted-foreground text-sm">Patient display is off.</span>
          <Button
            type="button"
            size="sm"
            disabled={presenter.starting}
            onClick={() => void presenter.start({ patientSlug, visitSlug, xOrgContext })}
          >
            {presenter.starting ? 'Starting…' : 'Start display'}
          </Button>
        </div>

        {err?.kind === 'popup_blocked' ? (
          <Alert variant="warning">
            <AlertTitle>The display window was blocked</AlertTitle>
            <AlertDescription>
              Allow pop-ups for this site, then press Start display again.
            </AlertDescription>
          </Alert>
        ) : null}
        {err?.kind === 'other_window' ? (
          <Alert variant="warning">
            <AlertTitle>A display session is open in another window</AlertTitle>
            <AlertDescription>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  presenter.requestOtherWindowEnd()
                  presenter.clearStartError()
                }}
              >
                End other window session
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}
        {err?.kind === 'conflict' && err.existingSessionSlug != null ? (
          <Alert variant="warning">
            <AlertTitle>You already have an open display session</AlertTitle>
            <AlertDescription>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  void presenter.endOpenSession(err.existingSessionSlug!, err.xOrgContext)
                }
              >
                End the open session
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}
        {err?.kind === 'forbidden' || err?.kind === 'failed' ? (
          <Alert variant="destructive">
            <AlertTitle>The display could not start</AlertTitle>
            <AlertDescription>{err.message}</AlertDescription>
          </Alert>
        ) : null}
      </section>
    )
  }

  const samePatient = active.patientSlug === patientSlug
  const sameVisit = samePatient && active.visitSlug === visitSlug

  if (!sameVisit) {
    return (
      <section
        aria-label="Patient display controls"
        className="flex flex-col gap-2 rounded-md border p-3"
        data-testid="workspace-presenter-bar"
      >
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge variant="outline">Presenting another visit</Badge>
          <Button asChild size="sm" variant="link" className="h-auto p-0">
            <Link to={visitWorkspacePath(active.patientSlug, active.visitSlug)}>
              Go to active visit
            </Link>
          </Button>
          {samePatient ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void presenter.changeVisit(visitSlug)}
            >
              Switch display to this visit
            </Button>
          ) : null}
        </div>
        {presenter.visitChangeBlocked ? (
          <p className="text-muted-foreground text-xs">
            This visit is on a different day. End the open session before starting a new display
            here.
          </p>
        ) : null}
      </section>
    )
  }

  return (
    <section
      aria-label="Patient display controls"
      className="flex flex-col gap-2 rounded-md border p-3"
      data-testid="workspace-presenter-bar"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">Display live</Badge>
          {presenter.state.liveScreenKey != null ? (
            <span className="text-muted-foreground text-xs">
              Showing {presenter.state.liveScreenKey}
            </span>
          ) : (
            <span className="text-muted-foreground text-xs">Welcome screen</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void presenter.endSession()}
          >
            End display
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            onClick={() => void presenter.closeDisplay()}
          >
            End and close display
          </Button>
        </div>
      </div>

      {presenter.screens.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5" data-testid="workspace-quick-show">
          {presenter.screens.map((screen) => (
            <Button
              key={screen.key}
              type="button"
              size="sm"
              variant={presenter.state.liveScreenKey === screen.key ? 'default' : 'outline'}
              onClick={() => presenter.show(screen.key)}
            >
              {screen.name}
            </Button>
          ))}
        </div>
      ) : null}
    </section>
  )
}
