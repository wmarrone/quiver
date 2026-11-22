import { useState } from 'react'
import { Link } from 'react-router-dom'
import { stepScreen, type PresentableScreen } from '@quiver/care-presenter'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'
import { useCdrPatientVisits } from '@/hooks/useCdrPatients'
import { formatDate, formatDateTime } from '@/lib/format'
import { PresenterAlerts } from './PresenterAlerts'
import { usePresenter } from './PresenterProvider'
import { PresenterScreenList } from './PresenterScreenList'
import { PresenterStatusPanel } from './PresenterStatusPanel'
import { SessionSummary } from './SessionSummary'
import { screenInputFor } from './presenterSettings'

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
        {ended && p.lastEnded != null ? (
          <SessionSummary
            patientSlug={patientSlug}
            visitSlug={p.lastEnded.visitSlug}
            title="This visit's display sessions"
          />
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
  const forThisVisit = (screen: PresentableScreen) => applies(screen, session.appointmentTypeKey)
  const nextScreen = stepScreen(p.screens, session.appointmentTypeKey, state.liveScreenKey, 'next')
  const previousScreen = stepScreen(
    p.screens,
    session.appointmentTypeKey,
    state.liveScreenKey,
    'previous',
  )

  const requestShow = (screen: PresentableScreen) => {
    const readiness = screen.readiness(screenInputFor(p.screenData[screen.key], session.marker))
    if (readiness !== 'ready' || !forThisVisit(screen)) {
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
            disabled={!canShow || previousScreen == null}
          >
            {previousScreen == null ? 'Start of list' : `Previous: ${previousScreen.name}`}
          </Button>
          <Button
            type="button"
            onClick={() => p.step('next')}
            disabled={!canShow || nextScreen == null}
          >
            {nextScreen == null ? 'End of list' : `Next: ${nextScreen.name}`}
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

      <PresenterAlerts
        phase={state.phase}
        disconnectCause={state.cause}
        patientChangePending={p.patientChangePending}
        visitChangeBlocked={p.visitChangeBlocked}
        confirmScreen={confirmScreen}
        showWarning={
          confirmScreen == null
            ? null
            : !forThisVisit(confirmScreen)
              ? 'not_for_visit'
              : confirmScreen.readiness(
                    screenInputFor(p.screenData[confirmScreen.key], session.marker),
                  ) === 'not_applicable'
                ? 'not_applicable'
                : 'not_ready'
        }
        onReopen={p.reopenWall}
        onEndForVisitChange={() => void p.endForVisitChange()}
        onShowAnyway={() => {
          if (confirmScreen == null) return
          p.show(confirmScreen.key)
          setConfirmKey(null)
        }}
        onCancelShow={() => setConfirmKey(null)}
      />

      <PresenterStatusPanel
        marker={session.marker}
        connected={connected}
        waiting={state.phase === 'waiting'}
        showing={showing}
        showingName={showingScreen?.name ?? null}
        visitSlug={session.visitSlug}
        visits={visits}
        onVisitChange={(v) => void p.changeVisit(v)}
        providerNotes={live?.providerNotes ?? null}
        LiveTools={live?.ProviderTools ?? null}
      />

      <PresenterScreenList
        screens={p.screens}
        readinessOf={(screen) =>
          screen.readiness(screenInputFor(p.screenData[screen.key], session.marker))
        }
        applies={forThisVisit}
        liveKey={state.liveScreenKey}
        phaseLive={state.phase === 'live'}
        canShow={canShow}
        onShow={requestShow}
      />
    </div>
  )
}
