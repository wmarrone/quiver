import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ScreenBody, WALL_BODY_PX, type PresentableScreen } from '@quiver/care-presenter'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { useCdrPatientVisits } from '@/hooks/useCdrPatients'
import { formatDate, formatDateTime } from '@/lib/format'
import { usePresenter } from './PresenterProvider'
import { SessionSummary } from './SessionSummary'
import { screenInputFor } from './presenterSettings'

const PREVIEW_SCALE = 0.22

/** The screen as the patient will see it, scaled down. Provider-only; never sent anywhere. */
function ScreenPreview({ screen }: { screen: PresentableScreen }) {
  return (
    <div
      aria-hidden
      className="relative shrink-0 overflow-hidden rounded border"
      style={{ width: 1280 * PREVIEW_SCALE, height: 720 * PREVIEW_SCALE }}
    >
      <div
        style={{
          width: 1280,
          height: 720,
          transform: `scale(${PREVIEW_SCALE})`,
          transformOrigin: 'top left',
          background: '#0b2545',
          color: '#ffffff',
          fontSize: WALL_BODY_PX,
          padding: '32px 64px',
          boxSizing: 'border-box',
          pointerEvents: 'none',
        }}
      >
        <ScreenBody screen={screen} viewModel={screen.previewViewModel} />
      </div>
    </div>
  )
}

function applies(screen: PresentableScreen, appointmentTypeKey: string | null): boolean {
  return (
    screen.appliesTo.length === 0 ||
    (appointmentTypeKey != null && screen.appliesTo.includes(appointmentTypeKey))
  )
}

/**
 * The provider's control surface for one open display session (QVR-213): choose screens, see what
 * the wall is actually showing, and end the session in the way you mean to.
 */
export function PresenterView({ patientSlug }: { patientSlug: string }) {
  const p = usePresenter()
  const visitsQuery = useCdrPatientVisits(patientSlug, {
    limit: 25,
    sort: 'scheduledAt',
    order: 'DESC',
  })
  const [confirmKey, setConfirmKey] = useState<string | null>(null)
  const session = p.session

  if (session == null || session.patientSlug !== patientSlug) {
    const ended = p.lastEnded != null && p.lastEnded.patientSlug === patientSlug
    const neverConnected = ended && p.lastEnded?.reason === 'pairing_timeout'
    return (
      <div className="flex flex-col gap-4">
        <Link
          className="text-primary text-sm hover:underline"
          to={`/clinical-review/${patientSlug}`}
        >
          ← Back to patient
        </Link>
        <Alert variant={ended ? (neverConnected ? 'warning' : 'success') : 'info'}>
          <AlertTitle>
            {neverConnected
              ? 'The display never connected'
              : ended
                ? 'Display session ended'
                : 'No display session is open'}
          </AlertTitle>
          <AlertDescription>
            {neverConnected
              ? 'The session was closed. Check that pop-ups are allowed for this site, then start the display again.'
              : ended
                ? 'The display is clear. What was shown is below.'
                : 'Start a display from the patient page to present screens to the patient.'}
          </AlertDescription>
        </Alert>
        {ended ? (
          <SessionSummary patientSlug={patientSlug} title="This visit's display sessions" />
        ) : null}
      </div>
    )
  }

  const { state } = p
  const name = `${session.label.givenName} ${session.label.familyName}`.trim()
  const live = p.screens.find((s) => s.key === state.liveScreenKey) ?? null
  const showing = state.wallShowing
  const showingScreen =
    showing?.kind === 'live' ? (p.screens.find((s) => s.key === showing.screenKey) ?? null) : null
  const confirmScreen = p.screens.find((s) => s.key === confirmKey) ?? null
  const connected = state.phase === 'paired' || state.phase === 'live'
  const canShow = connected && !p.patientChangePending
  const visits = visitsQuery.data?.items ?? []
  const currentVisit = visits.find((v) => v.slug === session.visitSlug) ?? null

  const requestShow = (screen: PresentableScreen) => {
    const readiness = screen.readiness(screenInputFor(p.screenData[screen.key], session.marker))
    if (readiness !== 'ready' || !applies(screen, session.appointmentTypeKey)) {
      setConfirmKey(screen.key)
      return
    }
    p.show(screen.key)
  }

  return (
    <div className="flex flex-col gap-4" data-testid="presenter-view">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            className="text-primary text-sm hover:underline"
            to={`/clinical-review/${patientSlug}`}
          >
            ← Back to patient
          </Link>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">Display for {name}</h1>
          <p className="text-muted-foreground text-sm" data-testid="presenter-context">
            {session.label.dateOfBirth != null
              ? `Date of birth ${formatDate(session.label.dateOfBirth)}`
              : 'Date of birth not on file'}
            {currentVisit != null ? ` · Visit ${formatDateTime(currentVisit.scheduledAt)}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => p.step('previous')}
            disabled={!canShow}
          >
            Previous
          </Button>
          <Button type="button" onClick={() => p.step('next')} disabled={!canShow}>
            Next
          </Button>
          <Button type="button" variant="outline" onClick={() => void p.endSession()}>
            End session
          </Button>
          <Button type="button" variant="destructive" onClick={() => void p.closeDisplay()}>
            End and close display
          </Button>
        </div>
      </div>

      <Alert variant="info" data-testid="fullscreen-warning">
        <AlertTitle>Make the display window full screen</AlertTitle>
        <AlertDescription>
          Move it to the patient's monitor and make it full screen (F11, or the green button on a
          Mac). A window that is not full screen can show the patient your browser tabs, bookmarks,
          and address bar.
        </AlertDescription>
      </Alert>

      {state.phase === 'waiting' ? (
        <Alert variant="info">
          <AlertTitle>Waiting for the display window</AlertTitle>
          <AlertDescription>
            <p>
              The display window opens on the patient screen. When it connects, the same code shows
              on both windows.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={p.reopenWall}
            >
              Open the display window again
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {state.phase === 'disconnected' ? (
        <Alert variant="destructive">
          <AlertTitle>Display disconnected</AlertTitle>
          <AlertDescription>
            <p>
              The patient display is not responding. It may be showing old information until it
              reconnects. The session ends if it does not come back.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={p.reopenWall}
            >
              Reconnect the display
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {p.patientChangePending ? (
        <Alert variant="warning">
          <AlertTitle>Display is blank while you are on another patient</AlertTitle>
          <AlertDescription>Return to this patient or end the session.</AlertDescription>
        </Alert>
      ) : null}

      {p.visitChangeBlocked ? (
        <Alert variant="warning">
          <AlertTitle>End this session to change patient or day</AlertTitle>
          <AlertDescription>
            <p>A display session continues only across visits on the same day.</p>
            <Button type="button" size="sm" className="mt-2" onClick={() => void p.endSession()}>
              End session
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {state.phase === 'live' ? (
        <Alert variant="warning" data-testid="patient-info-visible">
          <AlertTitle>Patient information is visible on the display</AlertTitle>
          <AlertDescription>
            Check that only the right people can see the patient screen.
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Display status</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-muted-foreground">Pairing code</span>
            <span
              className="rounded border px-3 py-1 font-mono text-lg tracking-widest"
              data-testid="provider-pairing-marker"
            >
              {session.marker}
            </span>
            <Badge variant={connected ? 'success' : 'warning'}>
              {connected ? 'Connected' : state.phase === 'waiting' ? 'Waiting' : 'Not connected'}
            </Badge>
          </div>
          <p data-testid="wall-showing">
            On the display now:{' '}
            <strong>
              {showing == null
                ? 'Unknown'
                : showing.kind === 'neutral'
                  ? 'Neutral screen'
                  : (showingScreen?.name ?? showing.screenKey)}
            </strong>
          </p>
          <div className="flex max-w-sm flex-col gap-1">
            <Label htmlFor="presenter-session-visit">Visit</Label>
            <Select
              value={session.visitSlug}
              onValueChange={(v) => void p.changeVisit(v)}
              disabled={visits.length === 0}
            >
              <SelectTrigger id="presenter-session-visit">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {visits.map((v) => (
                  <SelectItem key={v.slug} value={v.slug}>
                    {formatDateTime(v.scheduledAt)}
                    {v.appointmentType != null ? ` · ${v.appointmentType.name}` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {live?.providerNotes != null ? (
            <div className="rounded border p-3" data-testid="provider-notes">
              <p className="text-muted-foreground text-xs font-medium uppercase">
                Notes for you (not on the display)
              </p>
              <p>{live.providerNotes}</p>
            </div>
          ) : null}
          {live?.key === 'test-live' ? (
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => p.setScreenData('test-live', { ready: true })}
              >
                Simulate the result arriving
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {confirmScreen != null ? (
        <Alert variant="warning" data-testid="show-anyway">
          <AlertTitle>{confirmScreen.name} is not ready for this visit</AlertTitle>
          <AlertDescription>
            <p>
              {applies(confirmScreen, session.appointmentTypeKey)
                ? 'Its information has not arrived yet. The patient will see a plain "not ready" message.'
                : 'It is not meant for this type of visit.'}
            </p>
            <div className="mt-2 flex gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  p.show(confirmScreen.key)
                  setConfirmKey(null)
                }}
              >
                Show anyway
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setConfirmKey(null)}>
                Cancel
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Screens</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col gap-3">
            {p.screens.map((screen) => {
              const readiness = screen.readiness(
                screenInputFor(p.screenData[screen.key], session.marker),
              )
              const isLive = state.liveScreenKey === screen.key && state.phase === 'live'
              return (
                <li
                  key={screen.key}
                  className="flex flex-wrap items-center gap-4 rounded-md border p-3"
                  data-testid={`screen-${screen.key}`}
                >
                  <ScreenPreview screen={screen} />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{screen.name}</span>
                      {screen.isTestScreen ? <Badge variant="outline">Test</Badge> : null}
                      {readiness === 'ready' ? (
                        <Badge variant="success">Ready</Badge>
                      ) : readiness === 'not_applicable' ? (
                        <Badge variant="outline">Not applicable</Badge>
                      ) : (
                        <Badge variant="warning">Not ready</Badge>
                      )}
                      {!applies(screen, session.appointmentTypeKey) ? (
                        <Badge variant="warning">Not for this visit type</Badge>
                      ) : null}
                      {isLive ? <Badge>On the display</Badge> : null}
                    </div>
                    <p className="text-muted-foreground text-sm">{screen.description}</p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={isLive ? 'secondary' : 'default'}
                    disabled={!canShow}
                    onClick={() => requestShow(screen)}
                  >
                    {isLive ? 'Showing' : 'Show on display'}
                  </Button>
                </li>
              )
            })}
          </ul>
        </CardContent>
      </Card>
    </div>
  )
}
