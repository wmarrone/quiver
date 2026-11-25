import type { DisconnectCause, PresentableScreen, ProviderState } from '@quiver/care-presenter'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'

/** Waiting, disconnected, patient-change, visit-change, and show-anyway alerts for the presenter view. */
export function PresenterAlerts(props: {
  phase: ProviderState['phase']
  disconnectCause: DisconnectCause | null
  patientChangePending: boolean
  visitChangeBlocked: boolean
  confirmScreen: PresentableScreen | null
  /** Why Show anyway is asking: the copy must not call "not applicable" "not ready" (AC-08). */
  showWarning: 'not_ready' | 'not_applicable' | 'not_for_visit' | null
  onReopen: () => void
  onEndForVisitChange: () => void
  onShowAnyway: () => void
  onCancelShow: () => void
}) {
  const {
    phase,
    disconnectCause,
    patientChangePending,
    visitChangeBlocked,
    confirmScreen,
    showWarning,
    onReopen,
    onEndForVisitChange,
    onShowAnyway,
    onCancelShow,
  } = props
  const disconnectCopy =
    disconnectCause === 'wall_closed'
      ? 'The display is showing the welcome screen. This session ends about 10 seconds after the window was closed, unless you reconnect it.'
      : 'The display is showing the welcome screen. This session ends about 5 minutes after contact was lost, unless it reconnects.'
  return (
    <>
      {phase === 'waiting' ? (
        <Alert variant="info">
          <AlertTitle>Waiting for the display window</AlertTitle>
          <AlertDescription>
            <p>
              The display window opens on the patient screen. When it connects, the same code shows
              on both windows.
            </p>
            <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onReopen}>
              Open the display window again
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {phase === 'disconnected' ? (
        <Alert variant="destructive">
          <AlertTitle>Display disconnected</AlertTitle>
          <AlertDescription>
            <p>{disconnectCopy}</p>
            <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onReopen}>
              Reconnect the display
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {patientChangePending ? (
        <Alert variant="warning">
          <AlertTitle>Display is blank while you are on another patient</AlertTitle>
          <AlertDescription>Return to this patient or end the session.</AlertDescription>
        </Alert>
      ) : null}

      {visitChangeBlocked ? (
        <Alert variant="warning">
          <AlertTitle>End this session to change patient or day</AlertTitle>
          <AlertDescription>
            <p>A display session continues only across visits on the same day.</p>
            <Button type="button" size="sm" className="mt-2" onClick={onEndForVisitChange}>
              End session
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {phase === 'live' && !patientChangePending ? (
        <Alert variant="warning" data-testid="patient-info-visible">
          <AlertTitle>Patient information is visible on the display</AlertTitle>
          <AlertDescription>
            Check that only the right people can see the patient screen.
          </AlertDescription>
        </Alert>
      ) : null}

      {confirmScreen != null ? (
        <Alert variant="warning" data-testid="show-anyway">
          <AlertTitle>
            {showWarning === 'not_applicable'
              ? `${confirmScreen.name} is not applicable for this visit`
              : `${confirmScreen.name} is not ready for this visit`}
          </AlertTitle>
          <AlertDescription>
            <p>
              {showWarning === 'not_for_visit'
                ? 'It is not meant for this type of visit.'
                : showWarning === 'not_applicable'
                  ? 'It is marked not applicable for this visit. The patient will see that it does not apply.'
                  : 'Its information has not arrived yet. The patient will see a plain "not ready" message.'}
            </p>
            <div className="mt-2 flex gap-2">
              <Button type="button" size="sm" onClick={onShowAnyway}>
                Show anyway
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={onCancelShow}>
                Cancel
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : null}
    </>
  )
}
