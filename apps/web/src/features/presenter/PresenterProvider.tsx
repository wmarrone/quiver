import { ApiError } from '@quiver/api-client'
import {
  PRESENTER_TIMERS,
  SCREEN_REGISTRY,
  findPresentable,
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
  CARE_PRESENTER_CLIENT_END_REASONS,
  wallToProviderMessageSchema,
  type CarePresenterClientEndReason,
  type CarePresenterEndReason,
  type CarePresenterPatientLabel,
  type CarePresenterSession,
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
import { useLocation, useNavigate } from 'react-router-dom'
import { getCareAppOrigin } from '@/lib/env'
import { useApiClient } from '@/providers/ApiClientProvider'
import { registerPresenterEnder } from './presenterRuntime'
import {
  PRESENTER_STORAGE_KEY,
  WALL_WINDOW_FEATURES,
  WALL_WINDOW_NAME,
  patientSlugFromPath,
  presentableScreens,
  presenterIncludesTestScreens,
  presenterViewPath,
  screenInputFor,
} from './presenterSettings'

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
  returnToPatient: () => void
  /** Host data for a screen. Updating the live screen re-renders it in place (AC-09). */
  setScreenData: (screenKey: string, data: unknown) => void
  screenData: Record<string, unknown>
  /** Ends a session left open on this account (a crash, say) so a new one can start. */
  endOpenSession: (slug: string, xOrgContext: string | undefined) => Promise<void>
  /** Asks another window on this computer to end its session (AC-51). */
  requestOtherWindowEnd: () => void
  dismissClearEnded: () => void
}

const PresenterContext = createContext<PresenterContextValue | null>(null)

const LOCK_NAME = 'quiver-presenter-session'
const CHANNEL_NAME = 'quiver-presenter'
const END_TIMEOUT_MS = 2_500
/** App-wide activity is noted at most this often, so typing does not re-render the tree. */
const ACTIVITY_THROTTLE_MS = 1_000
const MARKER_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

const CLIENT_REASONS: readonly string[] = CARE_PRESENTER_CLIENT_END_REASONS

function isClientReason(reason: CarePresenterEndReason): reason is CarePresenterClientEndReason {
  return CLIENT_REASONS.includes(reason)
}

function isOpenPhase(phase: ProviderState['phase']): boolean {
  return phase === 'waiting' || phase === 'paired' || phase === 'live' || phase === 'disconnected'
}

function randomNonce(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function randomMarker(): string {
  const bytes = new Uint8Array(4)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => MARKER_ALPHABET[b % MARKER_ALPHABET.length]).join('')
}

/** A window we just created is blank and same-origin. An existing wall is cross-origin. */
function isBlankWindow(win: Window): boolean {
  try {
    return win.location.href === 'about:blank'
  } catch {
    return false
  }
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([
    p,
    new Promise<undefined>((resolve) => {
      setTimeout(() => resolve(undefined), ms)
    }),
  ])
}

/** One presenter session per computer (AC-51). Without Web Locks the server's 409 still guards. */
async function acquireSessionLock(): Promise<(() => void) | null> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  if (locks == null) return () => undefined
  return new Promise((resolve) => {
    void locks.request(LOCK_NAME, { ifAvailable: true }, (lock) => {
      if (lock == null) {
        resolve(null)
        return undefined
      }
      return new Promise<void>((release) => {
        resolve(() => release())
      })
    })
  })
}

interface StoredHandles {
  slug: string
  nonce: string
  marker: string
  xOrgContext: string | null
  pagehideAt: number | null
}

function readStored(): StoredHandles | null {
  try {
    const raw = window.sessionStorage.getItem(PRESENTER_STORAGE_KEY)
    if (raw == null) return null
    const v = JSON.parse(raw) as Partial<StoredHandles>
    if (typeof v.slug !== 'string' || typeof v.nonce !== 'string' || typeof v.marker !== 'string') {
      return null
    }
    return {
      slug: v.slug,
      nonce: v.nonce,
      marker: v.marker,
      xOrgContext: typeof v.xOrgContext === 'string' ? v.xOrgContext : null,
      pagehideAt: typeof v.pagehideAt === 'number' ? v.pagehideAt : null,
    }
  } catch {
    return null
  }
}

function writeStored(v: StoredHandles | null): void {
  try {
    if (v == null) window.sessionStorage.removeItem(PRESENTER_STORAGE_KEY)
    else window.sessionStorage.setItem(PRESENTER_STORAGE_KEY, JSON.stringify(v))
  } catch {
    // Storage is a convenience for reloads. Without it the server still closes the session.
  }
}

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
  const location = useLocation()
  const clock = props.now ?? Date.now
  const tickMs = props.tickMs ?? 1_000
  const heartbeatMs = props.heartbeatMs ?? PRESENTER_TIMERS.serverHeartbeatMs
  const careOrigin = useMemo(() => props.careOrigin ?? getCareAppOrigin(), [props.careOrigin])
  const registry = props.registry ?? SCREEN_REGISTRY
  const includeTest = props.includeTestScreens ?? presenterIncludesTestScreens()
  const screens = useMemo(() => presentableScreens(includeTest, registry), [includeTest, registry])

  const stateRef = useRef<ProviderState>(initialProviderState(clock()))
  const [state, setState] = useState<ProviderState>(stateRef.current)
  const sessionRef = useRef<ActivePresenterSession | null>(null)
  const [session, setSessionState] = useState<ActivePresenterSession | null>(null)
  const wallRef = useRef<Window | null>(null)
  const seqRef = useRef(0)
  const suppressRenderRef = useRef(false)
  const releaseLockRef = useRef<(() => void) | null>(null)
  const unmountedRef = useRef(false)
  const pendingEndRef = useRef<Promise<void>>(Promise.resolve())
  const recordChainRef = useRef<Promise<void>>(Promise.resolve())
  const screenDataRef = useRef<Record<string, unknown>>({})
  const [screenData, setScreenDataState] = useState<Record<string, unknown>>({})
  const wallClosedSentRef = useRef(false)
  const restoredRef = useRef(false)
  const channelRef = useRef<BroadcastChannel | null>(null)

  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState<StartDisplayError | null>(null)
  const [patientChangePending, setPatientChangePending] = useState(false)
  const [visitChangeBlocked, setVisitChangeBlocked] = useState(false)
  const [lastEnded, setLastEnded] = useState<PresenterContextValue['lastEnded']>(null)

  const latest = useRef({ client, careOrigin, screens, clock, props })
  latest.current = { client, careOrigin, screens, clock, props }

  const setSession = useCallback((next: ActivePresenterSession | null) => {
    sessionRef.current = next
    setSessionState(next)
  }, [])

  const post = useCallback((msg: ProviderToWallMessage) => {
    const win = wallRef.current
    if (win == null || win.closed) return
    // Exact target origin: a wall navigated elsewhere never receives patient information.
    win.postMessage(msg, latest.current.careOrigin)
  }, [])

  const openWall = useCallback((): Window | null => {
    const open =
      latest.current.props.openWindow ??
      ((url: string, name: string, features: string) => window.open(url, name, features))
    return open('', WALL_WINDOW_NAME, WALL_WINDOW_FEATURES)
  }, [])

  const teardownLocal = useCallback(() => {
    setSession(null)
    writeStored(null)
    releaseLockRef.current?.()
    releaseLockRef.current = null
    wallRef.current = null
    suppressRenderRef.current = false
    wallClosedSentRef.current = false
    setPatientChangePending(false)
    setVisitChangeBlocked(false)
  }, [setSession])

  const buildRender = useCallback((screenKey: string): ProviderToWallMessage | null => {
    const s = sessionRef.current
    const screen = findPresentable(latest.current.screens, screenKey, {
      includeTestScreens: true,
    })
    if (s == null || screen == null) return null
    const input = screenInputFor(screenDataRef.current[screenKey], s.marker)
    seqRef.current += 1
    return {
      v: 1,
      type: 'render',
      nonce: s.nonce,
      seq: seqRef.current,
      screenKey,
      viewModel: screen.buildViewModel(input),
      label: s.label,
    }
  }, [])

  const runEffect = useCallback(
    (effect: ProviderEffect, after: ProviderState) => {
      const s = sessionRef.current
      if (s == null) return
      switch (effect.type) {
        case 'sendPair':
          post({ v: 1, type: 'pair', nonce: s.nonce, marker: s.marker })
          return
        case 'sendRender': {
          if (suppressRenderRef.current) return
          const key = after.liveScreenKey
          const msg = key == null ? null : buildRender(key)
          post(msg ?? { v: 1, type: 'neutral', nonce: s.nonce })
          return
        }
        case 'sendNeutral':
          post({ v: 1, type: 'neutral', nonce: s.nonce })
          return
        case 'sendAck':
          post({ v: 1, type: 'ack', nonce: s.nonce })
          return
        case 'recordScreen': {
          const screen = latest.current.screens.find((x) => x.key === effect.screenKey)
          if (screen == null) return
          const readiness = screen.readiness(
            screenInputFor(screenDataRef.current[screen.key], s.marker),
          )
          // One at a time and in command order: overlapping requests could arrive out of order and
          // scramble the shown-screens record.
          const call = () =>
            latest.current.client.carePresenter.recordScreen(
              s.slug,
              { screenKey: screen.key, readiness, isTestScreen: screen.isTestScreen },
              s.xOrgContext,
            )
          recordChainRef.current = recordChainRef.current.then(call).then(
            () => undefined,
            () => undefined,
          )
          return
        }
        case 'endSession': {
          // The wall is told first: clearing the patient window never waits on the network.
          post(
            effect.closeWall
              ? { v: 1, type: 'close', nonce: s.nonce }
              : { v: 1, type: 'end', nonce: s.nonce },
          )
          const ended = {
            patientSlug: s.patientSlug,
            visitSlug: s.visitSlug,
            reason: effect.reason,
          }
          teardownLocal()
          setLastEnded(ended)
          const clientReason = isClientReason(effect.reason) ? effect.reason : null
          if (clientReason != null) {
            pendingEndRef.current = (async () => {
              try {
                await withTimeout(
                  latest.current.client.carePresenter.end(s.slug, clientReason, s.xOrgContext),
                  END_TIMEOUT_MS,
                )
              } catch {
                // The server closes an abandoned session itself (unknown, after five minutes).
              }
            })()
          }
          return
        }
        default: {
          const exhaustive: never = effect
          return exhaustive
        }
      }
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

  const endNow = useCallback(
    async (reason: CarePresenterClientEndReason) => {
      if (!isOpenPhase(stateRef.current.phase)) return
      dispatch({ type: 'end', reason, now: latest.current.clock() })
      await pendingEndRef.current
    },
    [dispatch],
  )

  // Teardown entry for sign-out, org switch, act-as, and the 401 handler (AC-78).
  useEffect(() => registerPresenterEnder(endNow), [endNow])

  // Unmount without a teardown call: ProtectedRoute swaps its children for a skeleton or a redirect to
  // sign-in when the session query is loading or fails, and that unmounts this provider. The wall must
  // not keep showing the patient, and this tab must not keep holding the one-session lock. (A reload
  // does not run this; the pagehide suspend and the resume path cover it.)
  useEffect(() => {
    // Strict Mode mounts, unmounts, and mounts again; the flag must be false on the second mount.
    unmountedRef.current = false
    return () => {
      unmountedRef.current = true
      void endNow('session_expired')
      releaseLockRef.current?.()
      releaseLockRef.current = null
    }
  }, [endNow])

  // Inbound messages from the wall: exact origin, exact source, and the shared schema.
  useEffect(() => {
    const onMessage = (ev: MessageEvent): void => {
      if (ev.origin !== latest.current.careOrigin) return
      const s = sessionRef.current
      if (s == null) return
      const parsed = wallToProviderMessageSchema.safeParse(ev.data)
      if (!parsed.success) return
      const msg = parsed.data
      if (wallRef.current == null) {
        // After a provider reload there is no window reference (a window cannot be reopened without
        // a click). The wall keeps reporting to its opener, so adopt the sender of the first message
        // that carries this session's nonce. The origin and schema checks above still apply, and the
        // nonce is only held by the wall that was paired with this session.
        const carried = msg.type === 'hello' || msg.type === 'state' ? msg.nonce : null
        if (carried !== s.nonce || ev.source == null) return
        wallRef.current = ev.source as Window
      } else if (ev.source !== wallRef.current) {
        return
      }
      const now = latest.current.clock()
      wallClosedSentRef.current = false
      switch (msg.type) {
        case 'hello':
          dispatch({ type: 'wallHello', now })
          return
        case 'state':
          dispatch({
            type: 'wallState',
            showing: msg.showing,
            paired: msg.nonce === s.nonce,
            now,
          })
          return
        case 'bye':
          dispatch({ type: 'wallClosed', now })
          return
        default: {
          const exhaustive: never = msg
          return exhaustive
        }
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [dispatch])

  // The clock: timers, plus noticing that the wall window was closed by hand.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = latest.current.clock()
      if (!isOpenPhase(stateRef.current.phase)) return
      const win = wallRef.current
      if (win != null && win.closed && !wallClosedSentRef.current) {
        wallClosedSentRef.current = true
        dispatch({ type: 'wallClosed', now })
      }
      dispatch({ type: 'tick', now })
    }, tickMs)
    return () => window.clearInterval(timer)
  }, [dispatch, tickMs])

  // Tell the server the provider is still here, and learn if the server ended the session.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const s = sessionRef.current
      if (s == null) return
      latest.current.client.carePresenter
        .heartbeat(s.slug, s.xOrgContext)
        .then((fresh: CarePresenterSession) => {
          if (fresh.status === 'ended' && sessionRef.current?.slug === s.slug) {
            dispatch({
              type: 'end',
              reason: fresh.endReason ?? 'unknown',
              now: latest.current.clock(),
            })
          }
        })
        .catch((e: unknown) => {
          if (e instanceof ApiError && e.status === 404 && sessionRef.current?.slug === s.slug) {
            dispatch({ type: 'end', reason: 'unknown', now: latest.current.clock() })
          }
        })
    }, heartbeatMs)
    return () => window.clearInterval(timer)
  }, [dispatch, heartbeatMs])

  // Closing or reloading this tab: suspend now, so the server can tell a reload from a walk-away.
  useEffect(() => {
    const onPageHide = (): void => {
      const s = sessionRef.current
      if (s == null) return
      const stored = readStored()
      if (stored != null) writeStored({ ...stored, pagehideAt: latest.current.clock() })
      void latest.current.client.carePresenter
        .suspend(s.slug, s.xOrgContext, { keepalive: true })
        .catch(() => undefined)
    }
    window.addEventListener('pagehide', onPageHide)
    return () => window.removeEventListener('pagehide', onPageHide)
  }, [])

  // One session per computer: another window may ask this one to end (AC-51).
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return undefined
    const channel = new BroadcastChannel(CHANNEL_NAME)
    channelRef.current = channel
    channel.onmessage = (ev: MessageEvent) => {
      if ((ev.data as { type?: unknown } | null)?.type === 'end-request') {
        void endNow('provider_end')
      }
    }
    return () => {
      channel.close()
      channelRef.current = null
    }
  }, [endNow])

  // Provider reload (AC-60): the server resumes the same session and the wall's next message pairs.
  useEffect(() => {
    if (restoredRef.current) return
    restoredRef.current = true
    const stored = readStored()
    if (stored == null) return
    const xOrg = stored.xOrgContext ?? undefined
    void (async () => {
      try {
        const resumed = await latest.current.client.carePresenter.resume(stored.slug, xOrg)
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
        // adopted from its next message instead (see the message handler). If it never speaks, the
        // contact timers run out as for any lost display.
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
          now: latest.current.clock(),
        })
      } catch {
        writeStored(null)
      }
    })()
  }, [dispatch, setSession])

  // Patient change (AC-42): the wall goes blank at once and the provider decides what happens next.
  useEffect(() => {
    const s = sessionRef.current
    if (s == null) return
    const pathPatient = patientSlugFromPath(location.pathname)
    if (pathPatient != null && pathPatient !== s.patientSlug && !suppressRenderRef.current) {
      suppressRenderRef.current = true
      post({ v: 1, type: 'neutral', nonce: s.nonce })
      setPatientChangePending(true)
    }
  }, [location.pathname, session, post])

  const start = useCallback(
    async (input: StartDisplayInput): Promise<boolean> => {
      setStartError(null)
      setLastEnded(null)
      // Opening the window must happen in the click, before any await, or the browser blocks it.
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
          started = await latest.current.client.carePresenter.start(
            { patientSlug: input.patientSlug, visitSlug: input.visitSlug },
            input.xOrgContext,
          )
        } catch (e) {
          release()
          abandon()
          if (e instanceof ApiError && e.status === 409) {
            // The problem body names the open session, but the shared client keeps only the
            // standard problem fields, so ask for the open session directly.
            const open = await latest.current.client.carePresenter
              .getActive(input.xOrgContext)
              .catch(() => null)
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
        suppressRenderRef.current = false
        seqRef.current = 0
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
        dispatch({ type: 'sessionStarted', nonce, marker, now: latest.current.clock() })
        // A new window is blank. An existing wall (cross-origin) is reused as it is (AC-18, AC-45).
        if (created) win.location.href = `${latest.current.careOrigin}/present`
        return true
      } finally {
        setStarting(false)
      }
    },
    [dispatch, openWall, setSession],
  )

  const show = useCallback(
    (screenKey: string) => {
      if (suppressRenderRef.current) return
      if (!latest.current.screens.some((s) => s.key === screenKey)) return
      dispatch({ type: 'show', screenKey, now: latest.current.clock() })
    },
    [dispatch],
  )

  const step = useCallback(
    (direction: StepDirection) => {
      const s = sessionRef.current
      if (s == null) return
      const target = stepScreen(
        latest.current.screens,
        s.appointmentTypeKey,
        stateRef.current.liveScreenKey,
        direction,
      )
      if (target != null) show(target.key)
    },
    [show],
  )

  const noteActivity = useCallback(() => {
    dispatch({ type: 'activity', now: latest.current.clock() })
  }, [dispatch])

  // Activity anywhere in Quiver counts (AC-54, AC-39): working on the chart while a screen is live
  // must not end the session. Capture phase, so a component that stops propagation still counts.
  useEffect(() => {
    let lastNoted = 0
    const onActivity = (): void => {
      if (!isOpenPhase(stateRef.current.phase)) return
      const now = latest.current.clock()
      if (now - lastNoted < ACTIVITY_THROTTLE_MS) return
      lastNoted = now
      dispatch({ type: 'activity', now })
    }
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const
    for (const name of events)
      window.addEventListener(name, onActivity, { capture: true, passive: true })
    return () => {
      for (const name of events) window.removeEventListener(name, onActivity, { capture: true })
    }
  }, [dispatch])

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
    if (isBlankWindow(win)) win.location.href = `${latest.current.careOrigin}/present`
    wallRef.current = win
    wallClosedSentRef.current = false
  }, [openWall])

  const changeVisit = useCallback(
    async (visitSlug: string) => {
      const s = sessionRef.current
      if (s == null) return
      setVisitChangeBlocked(false)
      try {
        const updated = await latest.current.client.carePresenter.changeVisit(
          s.slug,
          visitSlug,
          s.xOrgContext,
        )
        if (sessionRef.current?.slug !== s.slug) return
        setSession({
          ...s,
          visitSlug: updated.visit.slug,
          appointmentTypeKey: updated.visit.appointmentTypeKey,
        })
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          // A different day, or a different patient: this session must end (AC-42).
          setVisitChangeBlocked(true)
          return
        }
        throw e
      }
    },
    [setSession],
  )

  const confirmPatientChange = useCallback(() => endNow('patient_change'), [endNow])

  const returnToPatient = useCallback(() => {
    const s = sessionRef.current
    if (s == null) return
    suppressRenderRef.current = false
    setPatientChangePending(false)
    navigate(presenterViewPath(s.patientSlug))
    // Bring the wall back in step with what the provider had live.
    dispatch({ type: 'wallHello', now: latest.current.clock() })
  }, [dispatch, navigate])

  const setScreenData = useCallback(
    (screenKey: string, data: unknown) => {
      screenDataRef.current = { ...screenDataRef.current, [screenKey]: data }
      setScreenDataState(screenDataRef.current)
      // Same screen, new data: re-render in place without a new shown-screens entry (AC-09).
      if (stateRef.current.phase === 'live' && stateRef.current.liveScreenKey === screenKey) {
        runEffect({ type: 'sendRender' }, stateRef.current)
      }
    },
    [runEffect],
  )

  const endOpenSession = useCallback(async (slug: string, xOrgContext: string | undefined) => {
    await latest.current.client.carePresenter.end(slug, 'provider_end', xOrgContext)
    setStartError(null)
  }, [])

  const requestOtherWindowEnd = useCallback(() => {
    channelRef.current?.postMessage({ type: 'end-request' })
  }, [])

  const value = useMemo<PresenterContextValue>(
    () => ({
      starting,
      startError,
      clearStartError: () => setStartError(null),
      session,
      state,
      screens,
      patientChangePending,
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
      returnToPatient,
      setScreenData,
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
      patientChangePending,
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
      returnToPatient,
      setScreenData,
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
