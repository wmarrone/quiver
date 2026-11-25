import { ApiError, type CarePresenterApi } from '@quiver/api-client'
import type { ProviderEvent } from '@quiver/care-presenter'
import type { CarePresenterSession } from '@quiver/types'
import { useEffect, useRef, type RefObject } from 'react'
import { acquireSessionLock } from './sessionLock'
import { readStored, writeStored } from './storedHandles'
import type { ActivePresenterSession } from './PresenterProvider'

/**
 * The server side of an open session: heartbeat, suspend on tab close, and resume after reload.
 * The provider window performs these; the wall never calls the API.
 */
export function useServerSession(args: {
  clientRef: RefObject<CarePresenterApi>
  clock: () => number
  heartbeatMs: number
  sessionRef: { current: ActivePresenterSession | null }
  setSession: (next: ActivePresenterSession | null) => void
  dispatch: (event: ProviderEvent) => void
  unmountedRef: { current: boolean }
  releaseLockRef: { current: (() => void) | null }
  wallRef: { current: Window | null }
}): void {
  const {
    clientRef,
    clock,
    heartbeatMs,
    sessionRef,
    setSession,
    dispatch,
    unmountedRef,
    releaseLockRef,
    wallRef,
  } = args
  const restoredRef = useRef(false)

  useEffect(() => {
    const timer = window.setInterval(() => {
      const s = sessionRef.current
      if (s == null) return
      clientRef.current
        .heartbeat(s.slug, s.xOrgContext)
        .then((fresh: CarePresenterSession) => {
          if (fresh.status === 'ended' && sessionRef.current?.slug === s.slug) {
            dispatch({
              type: 'end',
              reason: fresh.endReason ?? 'unknown',
              now: clock(),
            })
          }
        })
        .catch((e: unknown) => {
          if (e instanceof ApiError && e.status === 404 && sessionRef.current?.slug === s.slug) {
            dispatch({ type: 'end', reason: 'unknown', now: clock() })
          }
        })
    }, heartbeatMs)
    return () => window.clearInterval(timer)
  }, [clientRef, clock, dispatch, heartbeatMs, sessionRef])

  useEffect(() => {
    const onPageHide = (): void => {
      const s = sessionRef.current
      if (s == null) return
      const stored = readStored()
      if (stored != null) writeStored({ ...stored, pagehideAt: clock() })
      void clientRef.current
        .suspend(s.slug, s.xOrgContext, { keepalive: true })
        .catch(() => undefined)
    }
    window.addEventListener('pagehide', onPageHide)
    return () => window.removeEventListener('pagehide', onPageHide)
  }, [clientRef, clock, sessionRef])

  // Provider reload (AC-60): the server resumes the same session and the wall's next message pairs.
  useEffect(() => {
    if (restoredRef.current) return
    restoredRef.current = true
    const stored = readStored()
    if (stored == null) return
    const xOrg = stored.xOrgContext ?? undefined
    void (async () => {
      try {
        const resumed = await clientRef.current.resume(stored.slug, xOrg)
        if (resumed.session.status === 'ended' || resumed.label == null) {
          writeStored(null)
          return
        }
        const release = await acquireSessionLock()
        if (release == null) {
          writeStored(null)
          return
        }
        if (unmountedRef.current) {
          // Unmounted while resuming: leave the handles for the next mount and give the lock back.
          release()
          return
        }
        releaseLockRef.current = release
        // No window.open here: this runs without a click and a blocker would drop it. The wall is
        // adopted from its next message instead. If it never speaks, the contact timers run out.
        wallRef.current = null
        setSession({
          slug: resumed.session.slug,
          patientSlug: resumed.session.patientSlug,
          visitSlug: resumed.session.visit.slug,
          appointmentTypeKey: resumed.session.visit.appointmentTypeKey,
          xOrgContext: xOrg,
          label: resumed.label,
          nonce: stored.nonce,
          marker: stored.marker,
        })
        writeStored({ ...stored, pagehideAt: null })
        dispatch({
          type: 'sessionRestored',
          nonce: stored.nonce,
          marker: stored.marker,
          liveScreenKey: resumed.session.liveScreenKey,
          now: clock(),
        })
      } catch {
        writeStored(null)
      }
    })()
  }, [clientRef, clock, dispatch, releaseLockRef, setSession, unmountedRef, wallRef])
}
