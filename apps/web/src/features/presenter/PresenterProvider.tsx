import { ApiError, type CarePresenterApi } from '@quiver/api-client'
import {
  PRESENTER_TIMERS,
  SCREEN_REGISTRY,
  initialProviderState,
  reduceProvider,
  stepScreen,
  type PresentableScreen,
  type ProviderEffect,
  type ProviderEvent,
  type ProviderState,
  type StepDirection,
} from '@quiver/care-presenter'
import {
  CARE_PRESENTER_SESSION_NOT_FOUND,
  type CarePresenterClientEndReason,
  type CarePresenterEndReason,
  type CarePresenterPatientLabel,
  type ProviderToWallMessage,
} from '@quiver/types'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useNavigate } from 'react-router-dom'
import { getCareAppOrigin } from '@/lib/env'
import { useApiClient } from '@/providers/ApiClientProvider'
import { applyPresenterEffect, buildWallRender } from './applyPresenterEffect'
import {
  registerPresenterEnder,
  resolvePresenterReturnPath,
  setActivePresenterXOrgContext,
} from './presenterRuntime'
import {
  presentableScreens,
  presenterIncludesTestScreens,
  presenterViewPath,
} from './presenterSettings'
import { isBlankWindow, isOpenPhase, randomMarker, randomNonce } from './presenterWindow'
import { acquireSessionLock } from './sessionLock'
import { writeStored } from './storedHandles'
import { useActivityCapture } from './useActivityCapture'
import { usePatientChangeGuard } from './usePatientChangeGuard'
import { usePresenterClock } from './usePresenterClock'
import { useServerSession } from './useServerSession'
import { useSessionChannel } from './useSessionChannel'
import { useScreenSources } from './useScreenSources'
import { useWallInbox } from './useWallInbox'
import { useWallWindow } from './useWallWindow'

/** What the provider window knows about its one open session. No PHI beyond the wall label. */
export interface ActivePresenterSession {
  slug: string
  patientSlug: string
  visitSlug: string
  appointmentTypeKey: string | null
  /** The `X-Org-Context` the session was started under. Every later call must reuse it. */
  xOrgContext: string | undefined
  label: CarePresenterPatientLabel
  nonce: string
  marker: string
}

export type StartDisplayError =
  | { kind: 'popup_blocked' }
  | { kind: 'other_window' }
  | { kind: 'conflict'; existingSessionSlug: string | null; xOrgContext: string | undefined }
  | { kind: 'forbidden'; message: string }
  | { kind: 'failed'; message: string }

export interface StartDisplayInput {
  patientSlug: string
  visitSlug: string
  xOrgContext: string | undefined
}

export interface PresenterContextValue {
  /** True from the start click until the API answers. */
  starting: boolean
  startError: StartDisplayError | null
  clearStartError: () => void
  session: ActivePresenterSession | null
  state: ProviderState
  /** The screens this build may present. */
  screens: PresentableScreen[]
  /** The patient or day changed under a live session: the wall is blank until the provider decides. */
  patientChangePending: boolean
  visitChangeBlocked: boolean
  /** Set when the last session ended, so the view can show its summary. */
  lastEnded: { patientSlug: string; visitSlug: string; reason: CarePresenterEndReason } | null
  /** Must be called straight from a click: it opens the wall window before any await. */
  start: (input: StartDisplayInput) => Promise<boolean>
  show: (screenKey: string) => void
  step: (direction: StepDirection) => void
  noteActivity: () => void
  /** Provider ended the session and the wall stays open on its neutral screen. */
  endSession: () => Promise<void>
  /** Provider ended the session and the wall window closes. */
  closeDisplay: () => Promise<void>
  reopenWall: () => void
  changeVisit: (visitSlug: string) => Promise<void>
  confirmPatientChange: () => Promise<void>
  /** Ends because the visit is a different patient or a different day (AC-42). */
  endForVisitChange: () => Promise<void>
  returnToPatient: () => void
  screenData: Record<string, unknown>
  /** Ends a session left open on this account (a crash, say) so a new one can start. */
  endOpenSession: (slug: string, xOrgContext: string | undefined) => Promise<void>
  /** Asks another window on this computer to end its session (AC-51). */
  requestOtherWindowEnd: () => void
  dismissClearEnded: () => void
}

const PresenterContext = createContext<PresenterContextValue | null>(null)

export interface PresenterProviderProps {
  children: ReactNode
  /** Injected for tests. Each defaults to the real value. */
  careOrigin?: string
  registry?: readonly PresentableScreen[]
  includeTestScreens?: boolean
  openWindow?: (url: string, name: string, features: string) => Window | null
  now?: () => number
  tickMs?: number
  heartbeatMs?: number
}

/**
 * Owns the provider side of presenter mode (QVR-213): the one open session, the wall window, the
 * message bus, and the session timers. Mounted once above the routes so the session survives
 * navigation. All decisions are made by the pure `reduceProvider` machine; this component only
 * performs its effects (messages, API calls, storage).
 */
export function PresenterProvider(props: PresenterProviderProps) {
  const client = useApiClient()
  const navigate = useNavigate()
  const clock = props.now ?? Date.now
  const tickMs = props.tickMs ?? 1_000
  const heartbeatMs = props.heartbeatMs ?? PRESENTER_TIMERS.serverHeartbeatMs
  const careOrigin = useMemo(() => props.careOrigin ?? getCareAppOrigin(), [props.careOrigin])
  const registry = props.registry ?? SCREEN_REGISTRY
  const includeTest = props.includeTestScreens ?? presenterIncludesTestScreens()
  const screens = useMemo(() => presentableScreens(includeTest, registry), [includeTest, registry])

  const clientRef = useRef<CarePresenterApi>(client.carePresenter)
  clientRef.current = client.carePresenter
  const clockRef = useRef(clock)
  clockRef.current = clock
  const stableClock = useCallback(() => clockRef.current(), [])

  const stateRef = useRef<ProviderState>(initialProviderState(clock()))
  const [state, setState] = useState<ProviderState>(stateRef.current)
  const sessionRef = useRef<ActivePresenterSession | null>(null)
  const [session, setSessionState] = useState<ActivePresenterSession | null>(null)
  const releaseLockRef = useRef<(() => void) | null>(null)
  const unmountedRef = useRef(false)
  const pendingEndRef = useRef<Promise<void>>(Promise.resolve())
  const recordChainRef = useRef<Promise<void>>(Promise.resolve())
  const dispatchRef = useRef<(event: ProviderEvent) => void>(() => {})
  const screenDataRef = useRef<Record<string, unknown>>({})
  const [screenData, setScreenDataState] = useState<Record<string, unknown>>({})

  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState<StartDisplayError | null>(null)
  const [visitChangeBlocked, setVisitChangeBlocked] = useState(false)
  const [lastEnded, setLastEnded] = useState<PresenterContextValue['lastEnded']>(null)

  const screensRef = useRef(screens)
  screensRef.current = screens

  const { wallRef, wallClosedSentRef, post, openWall, careOriginRef } = useWallWindow(
    careOrigin,
    props.openWindow,
  )

  const setSession = useCallback((next: ActivePresenterSession | null) => {
    sessionRef.current = next
    setActivePresenterXOrgContext(next?.xOrgContext)
    setSessionState(next)
  }, [])

  const teardownLocal = useCallback(() => {
    setSession(null)
    writeStored(null)
    releaseLockRef.current?.()
    releaseLockRef.current = null
    wallRef.current = null
    wallClosedSentRef.current = false
    setVisitChangeBlocked(false)
  }, [setSession, wallClosedSentRef, wallRef])

  const buildRender = useCallback(
    (screenKey: string, seq: number): ProviderToWallMessage | null =>
      buildWallRender({
        session: sessionRef.current,
        screens: screensRef.current,
        screenData: screenDataRef.current,
        seq,
        screenKey,
      }),
    [],
  )

  const runEffect = useCallback(
    (effect: ProviderEffect, after: ProviderState) => {
      applyPresenterEffect(effect, after, {
        session: sessionRef.current,
        screens: screensRef.current,
        screenData: screenDataRef.current,
        post,
        client: clientRef.current,
        buildRender,
        recordChain: recordChainRef,
        pendingEnd: pendingEndRef,
        teardownLocal,
        onSessionLost: () => {
          if (!isOpenPhase(stateRef.current.phase)) return
          dispatchRef.current({ type: 'end', reason: 'unknown', now: clockRef.current() })
        },
        setLastEnded,
      })
    },
    [buildRender, post, teardownLocal],
  )

  const dispatch = useCallback(
    (event: ProviderEvent) => {
      const step = reduceProvider(stateRef.current, event)
      stateRef.current = step.state
      setState(step.state)
      for (const effect of step.effects) runEffect(effect, step.state)
    },
    [runEffect],
  )
  dispatchRef.current = dispatch

  const endNow = useCallback(
    async (reason: CarePresenterClientEndReason) => {
      if (!isOpenPhase(stateRef.current.phase)) return
      dispatch({ type: 'end', reason, now: stableClock() })
      await pendingEndRef.current
    },
    [dispatch, stableClock],
  )

  useEffect(() => registerPresenterEnder(endNow), [endNow])

  // Unmount without a teardown call: ProtectedRoute swaps its children for a skeleton or a redirect to
  // sign-in when the session query is loading or fails, and that unmounts this provider. The wall must
  // not keep showing the patient, and this tab must not keep holding the one-session lock.
  useEffect(() => {
    unmountedRef.current = false
    return () => {
      unmountedRef.current = true
      setActivePresenterXOrgContext(undefined)
      void endNow('session_expired')
      releaseLockRef.current?.()
      releaseLockRef.current = null
    }
  }, [endNow])

  useWallInbox({
    careOriginRef,
    wallRef,
    wallClosedSentRef,
    sessionRef,
    clock: stableClock,
    dispatch,
  })
  usePresenterClock({
    tickMs,
    clock: stableClock,
    dispatch,
    wallRef,
    wallClosedSentRef,
    phaseRef: stateRef,
  })
  useServerSession({
    clientRef,
    clock: stableClock,
    heartbeatMs,
    sessionRef,
    setSession,
    dispatch,
    unmountedRef,
    releaseLockRef,
    wallRef,
  })
  useActivityCapture({ clock: stableClock, dispatch, phaseRef: stateRef })
  usePatientChangeGuard({
    sessionRef,
    session,
    held: state.held,
    dispatch,
    clock: stableClock,
  })
  useScreenSources({
    session,
    screens,
    screenDataRef,
    setScreenData: setScreenDataState,
    dispatch,
    clock: stableClock,
  })
  const { requestOtherWindowEnd } = useSessionChannel(() => endNow('provider_end'))

  const start = useCallback(
    async (input: StartDisplayInput): Promise<boolean> => {
      setStartError(null)
      setLastEnded(null)
      const win = openWall()
      if (win == null) {
        setStartError({ kind: 'popup_blocked' })
        return false
      }
      const created = isBlankWindow(win)
      const abandon = () => {
        if (created) win.close()
      }
      setStarting(true)
      try {
        const release = await acquireSessionLock()
        if (release == null) {
          abandon()
          setStartError({ kind: 'other_window' })
          return false
        }
        let started
        try {
          started = await clientRef.current.start(
            { patientSlug: input.patientSlug, visitSlug: input.visitSlug },
            input.xOrgContext,
          )
        } catch (e) {
          release()
          abandon()
          if (e instanceof ApiError && e.status === 409) {
            const open = await clientRef.current.getActive(input.xOrgContext).catch(() => null)
            setStartError({
              kind: 'conflict',
              existingSessionSlug: open?.slug ?? null,
              xOrgContext: input.xOrgContext,
            })
          } else if (e instanceof ApiError && e.status === 403) {
            setStartError({ kind: 'forbidden', message: e.detail ?? e.title })
          } else {
            setStartError({
              kind: 'failed',
              message:
                e instanceof ApiError ? (e.detail ?? e.title) : 'Could not start the display.',
            })
          }
          return false
        }
        releaseLockRef.current = release
        const nonce = randomNonce()
        const marker = randomMarker()
        wallRef.current = win
        wallClosedSentRef.current = false
        const next: ActivePresenterSession = {
          slug: started.session.slug,
          patientSlug: input.patientSlug,
          visitSlug: input.visitSlug,
          appointmentTypeKey: started.session.visit.appointmentTypeKey,
          xOrgContext: input.xOrgContext,
          label: started.label ?? { givenName: '', familyName: '', dateOfBirth: null },
          nonce,
          marker,
        }
        setSession(next)
        writeStored({
          slug: next.slug,
          nonce,
          marker,
          xOrgContext: input.xOrgContext ?? null,
          pagehideAt: null,
        })
        dispatch({ type: 'sessionStarted', nonce, marker, now: stableClock() })
        if (created) win.location.href = `${careOriginRef.current}/present`
        return true
      } finally {
        setStarting(false)
      }
    },
    [careOriginRef, dispatch, openWall, setSession, stableClock, wallClosedSentRef, wallRef],
  )

  const show = useCallback(
    (screenKey: string) => {
      if (!screensRef.current.some((s) => s.key === screenKey)) return
      dispatch({ type: 'show', screenKey, now: stableClock() })
    },
    [dispatch, stableClock],
  )

  const step = useCallback(
    (direction: StepDirection) => {
      const s = sessionRef.current
      if (s == null) return
      const target = stepScreen(
        screensRef.current,
        s.appointmentTypeKey,
        stateRef.current.liveScreenKey,
        direction,
      )
      if (target != null) show(target.key)
    },
    [show],
  )

  const noteActivity = useCallback(() => {
    dispatch({ type: 'activity', now: stableClock() })
  }, [dispatch, stableClock])

  const endSession = useCallback(() => endNow('provider_end'), [endNow])
  const closeDisplay = useCallback(() => endNow('provider_close'), [endNow])

  const reopenWall = useCallback(() => {
    const s = sessionRef.current
    if (s == null) return
    const win = openWall()
    if (win == null) {
      setStartError({ kind: 'popup_blocked' })
      return
    }
    if (isBlankWindow(win)) win.location.href = `${careOriginRef.current}/present`
    wallRef.current = win
    wallClosedSentRef.current = false
  }, [careOriginRef, openWall, wallClosedSentRef, wallRef])

  const changeVisit = useCallback(
    async (visitSlug: string) => {
      const s = sessionRef.current
      if (s == null) return
      setVisitChangeBlocked(false)
      try {
        const updated = await clientRef.current.changeVisit(s.slug, visitSlug, s.xOrgContext)
        if (sessionRef.current?.slug !== s.slug) return
        setSession({
          ...s,
          visitSlug: updated.visit.slug,
          appointmentTypeKey: updated.visit.appointmentTypeKey,
        })
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          setVisitChangeBlocked(true)
          return
        }
        if (
          e instanceof ApiError &&
          e.status === 404 &&
          e.code === CARE_PRESENTER_SESSION_NOT_FOUND &&
          sessionRef.current?.slug === s.slug
        ) {
          dispatch({ type: 'end', reason: 'unknown', now: stableClock() })
          return
        }
        throw e
      }
    },
    [dispatch, setSession, stableClock],
  )

  const confirmPatientChange = useCallback(() => endNow('patient_change'), [endNow])
  const endForVisitChange = useCallback(() => endNow('visit_change'), [endNow])

  const returnToPatient = useCallback(() => {
    const s = sessionRef.current
    if (s == null) return
    navigate(resolvePresenterReturnPath(s, presenterViewPath(s.patientSlug)))
    dispatch({ type: 'releaseWall', now: stableClock() })
  }, [dispatch, navigate, stableClock])

  const endOpenSession = useCallback(async (slug: string, xOrgContext: string | undefined) => {
    await clientRef.current.end(slug, 'provider_end', xOrgContext)
    setStartError(null)
  }, [])

  const value = useMemo<PresenterContextValue>(
    () => ({
      starting,
      startError,
      clearStartError: () => setStartError(null),
      session,
      state,
      screens,
      patientChangePending: state.held,
      visitChangeBlocked,
      lastEnded,
      start,
      show,
      step,
      noteActivity,
      endSession,
      closeDisplay,
      reopenWall,
      changeVisit,
      confirmPatientChange,
      endForVisitChange,
      returnToPatient,
      screenData,
      endOpenSession,
      requestOtherWindowEnd,
      dismissClearEnded: () => setLastEnded(null),
    }),
    [
      starting,
      startError,
      session,
      state,
      screens,
      visitChangeBlocked,
      lastEnded,
      start,
      show,
      step,
      noteActivity,
      endSession,
      closeDisplay,
      reopenWall,
      changeVisit,
      confirmPatientChange,
      endForVisitChange,
      returnToPatient,
      screenData,
      endOpenSession,
      requestOtherWindowEnd,
    ],
  )

  return <PresenterContext.Provider value={value}>{props.children}</PresenterContext.Provider>
}

export function usePresenter(): PresenterContextValue {
  const ctx = useContext(PresenterContext)
  if (ctx == null) {
    throw new Error('usePresenter must be used within PresenterProvider')
  }
  return ctx
}

/** Safe outside the provider, for shells that render before it mounts. */
export function usePresenterOptional(): PresenterContextValue | null {
  return useContext(PresenterContext)
}
