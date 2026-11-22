import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { CARE_PRESENTER_DEFAULT_TIME_ZONE, calendarDateInZone } from '@quiver/types'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { useCdrPatientVisits } from '@/hooks/useCdrPatients'
import { useOrgContext } from '@/hooks/useOrgContext'
import { formatDateTime } from '@/lib/format'
import { usePresenter } from './PresenterProvider'
import { hasPresentableScreens, isAdminClinicalPath, presenterViewPath } from './presenterSettings'

/**
 * Whether a visit falls on today's date. The day is judged in the zone the server falls back to, so
 * the default pick agrees with the server's same-day rule except for a location in another zone;
 * the server stays the authority and the provider can always choose another visit.
 */
function isToday(iso: string | null, now: Date): boolean {
  if (iso == null) return false
  const zone = CARE_PRESENTER_DEFAULT_TIME_ZONE
  const day = calendarDateInZone(iso, zone)
  return day != null && day === calendarDateInZone(now.toISOString(), zone)
}

/**
 * Starts a display session for one patient and visit from the patient detail page. Hidden when no
 * screen is switched on in this build, so nobody opens an empty presenter view.
 */
export function StartDisplayButton({ patientSlug }: { patientSlug: string }) {
  const presenter = usePresenter()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { xOrgContext } = useOrgContext()
  const visitsQuery = useCdrPatientVisits(patientSlug, {
    limit: 25,
    sort: 'scheduledAt',
    order: 'DESC',
  })
  const visits = useMemo(() => visitsQuery.data?.items ?? [], [visitsQuery.data])
  const [chosen, setChosen] = useState<string | null>(null)

  // Default to today's visit (AC-12), else the most recent one.
  const defaultVisit = useMemo(() => {
    const today = visits.find((v) => isToday(v.scheduledAt, new Date()))
    return (today ?? visits[0])?.slug ?? null
  }, [visits])
  const visitSlug = chosen ?? defaultVisit

  useEffect(() => {
    setChosen(null)
  }, [patientSlug])

  // Not on the operator's view of a practice: the presenter view is a customer route (QVR-213).
  if (!hasPresentableScreens() || isAdminClinicalPath(pathname)) return null

  const active = presenter.session
  if (active != null) {
    return active.patientSlug === patientSlug ? (
      <Button asChild variant="outline" size="sm">
        <Link to={presenterViewPath(patientSlug)}>Open presenter view</Link>
      </Button>
    ) : (
      <p className="text-muted-foreground text-sm">
        A display session is open for another patient.{' '}
        <Link className="text-primary hover:underline" to={presenterViewPath(active.patientSlug)}>
          Go to it
        </Link>
      </p>
    )
  }

  const error = presenter.startError
  const onStart = () => {
    if (visitSlug == null) return
    // `start` opens the window before its first await, so the browser treats it as a click.
    void presenter.start({ patientSlug, visitSlug, xOrgContext }).then((ok) => {
      if (ok) navigate(presenterViewPath(patientSlug))
    })
  }

  return (
    <div className="flex flex-col gap-2" data-testid="start-display">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="presenter-visit">Visit to present</Label>
          <Select
            value={visitSlug ?? undefined}
            onValueChange={setChosen}
            disabled={visits.length === 0}
          >
            <SelectTrigger id="presenter-visit" className="w-72">
              <SelectValue placeholder={visitsQuery.isLoading ? 'Loading visits…' : 'No visits'} />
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
        <Button type="button" onClick={onStart} disabled={visitSlug == null || presenter.starting}>
          {presenter.starting ? 'Starting…' : 'Start display'}
        </Button>
      </div>
      {visitsQuery.isError ? (
        <p className="text-destructive text-sm" role="alert">
          Could not load visits for this patient.
        </p>
      ) : null}
      {error?.kind === 'popup_blocked' ? (
        <Alert variant="warning">
          <AlertTitle>The display window was blocked</AlertTitle>
          <AlertDescription>
            Allow pop-ups for this site in your browser, then press Start display again.
          </AlertDescription>
        </Alert>
      ) : null}
      {error?.kind === 'other_window' ? (
        <Alert variant="warning">
          <AlertTitle>A display session is open in another window</AlertTitle>
          <AlertDescription>
            <p>Only one display session can run on this computer at a time.</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={() => {
                presenter.requestOtherWindowEnd()
                presenter.clearStartError()
              }}
            >
              End it
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {error?.kind === 'conflict' ? (
        <Alert variant="warning">
          <AlertTitle>You already have an open display session</AlertTitle>
          <AlertDescription>
            <p>End it before starting another.</p>
            {error.existingSessionSlug != null ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2"
                onClick={() =>
                  void presenter.endOpenSession(error.existingSessionSlug!, error.xOrgContext)
                }
              >
                End the open session
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}
      {error?.kind === 'forbidden' || error?.kind === 'failed' ? (
        <Alert variant="destructive">
          <AlertTitle>The display could not start</AlertTitle>
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}
