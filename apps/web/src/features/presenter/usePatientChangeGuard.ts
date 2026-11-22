import type { ProviderEvent } from '@quiver/care-presenter'
import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { patientSlugFromPath } from './presenterSettings'
import type { ActivePresenterSession } from './PresenterProvider'

/**
 * Patient change (AC-42): opening a different patient tells the machine to hold the wall on the
 * welcome screen until the provider returns or ends the session.
 */
export function usePatientChangeGuard(args: {
  sessionRef: { current: ActivePresenterSession | null }
  session: ActivePresenterSession | null
  held: boolean
  dispatch: (event: ProviderEvent) => void
  clock: () => number
}): void {
  const { sessionRef, session, held, dispatch, clock } = args
  const location = useLocation()
  useEffect(() => {
    const s = sessionRef.current
    if (s == null || held) return
    const pathPatient = patientSlugFromPath(location.pathname)
    if (pathPatient != null && pathPatient !== s.patientSlug) {
      dispatch({ type: 'holdWall', now: clock() })
    }
  }, [clock, dispatch, held, location.pathname, session, sessionRef])
}
