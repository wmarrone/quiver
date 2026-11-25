import { useCallback, useEffect, useRef, useState } from 'react'
import { providerToWallMessageSchema, type WallToProviderMessage } from '@quiver/types'
import { findPresentable, type PresentableScreen } from '../contract'
import { PRESENTER_TIMERS } from '../timers'
import {
  INITIAL_WALL_STATE,
  reduceWall,
  shouldShowPairingMarker,
  wallShowing,
  type WallEvent,
  type WallState,
} from '../wallMachine'
import { LiveFrame } from './LiveFrame'
import { NeutralScreen } from './NeutralScreen'
import { PairingMarker } from './PairingMarker'
import { ScreenBody, ScreenErrorBoundary } from './ScreenBody'
import { wallRootStyle } from './wallStyles'

export interface WallAppProps {
  /** Exact origin of the staff app. The only origin the wall listens to or talks to. */
  staffOrigin: string
  registry: readonly PresentableScreen[]
  includeTestScreens: boolean
  /** Injected for tests. Defaults to the real window, opener, and clock. */
  win?: Window
  opener?: Window | null
  now?: () => number
}

/**
 * The patient window (spec section 1). A passive display: it has no controls, never calls the API,
 * holds no cookie or token, writes nothing to storage or history, and keeps everything in memory.
 *
 * It trusts a message only when the sender is its opener, the origin is exactly the staff origin,
 * and the payload passes the shared schema. Without an opener it can never pair (AC-52).
 */
export function WallApp(props: WallAppProps) {
  const { staffOrigin, registry, includeTestScreens } = props
  const win = props.win ?? window
  const opener = props.opener === undefined ? win.opener : props.opener
  const clock = props.now ?? Date.now
  const stateRef = useRef<WallState>(INITIAL_WALL_STATE)
  const [state, setState] = useState<WallState>(INITIAL_WALL_STATE)

  const dispatch = useCallback((event: WallEvent) => {
    const next = reduceWall(stateRef.current, event)
    if (next !== stateRef.current) {
      stateRef.current = next
      setState(next)
    }
  }, [])

  const post = useCallback(
    (message: WallToProviderMessage) => {
      // Exact target origin: if the opener was navigated elsewhere, the browser drops the message.
      opener?.postMessage(message, staffOrigin)
    },
    [opener, staffOrigin],
  )

  useEffect(() => {
    if (opener == null) return undefined
    const options = { includeTestScreens }

    const onMessage = (ev: MessageEvent): void => {
      if (ev.origin !== staffOrigin) return
      if (ev.source !== opener) return
      const parsed = providerToWallMessageSchema.safeParse(ev.data)
      if (!parsed.success) return
      const msg = parsed.data
      const now = clock()
      switch (msg.type) {
        case 'pair':
          dispatch({ type: 'pair', nonce: msg.nonce, marker: msg.marker, now })
          return
        case 'render': {
          // AC-02, AC-04, BR-4: an unknown, unsafe, or switched-off screen fails to neutral.
          if (findPresentable(registry, msg.screenKey, options) == null) {
            dispatch({ type: 'screenFailed' })
            return
          }
          dispatch({ ...msg, now })
          return
        }
        case 'neutral':
          dispatch(msg)
          return
        case 'ack':
          dispatch({ type: 'ack', nonce: msg.nonce, now })
          return
        case 'end':
          dispatch(msg)
          return
        case 'close':
          if (stateRef.current.nonce === msg.nonce) {
            dispatch({ type: 'end', nonce: msg.nonce })
            win.close()
          }
          return
        default: {
          const exhaustive: never = msg
          return exhaustive
        }
      }
    }

    const report = (): void => {
      post({
        v: 1,
        type: 'state',
        nonce: stateRef.current.nonce,
        showing: wallShowing(stateRef.current),
      })
    }

    const onPageHide = (): void => post({ v: 1, type: 'bye' })

    win.addEventListener('message', onMessage)
    win.addEventListener('pagehide', onPageHide)
    post({ v: 1, type: 'hello', nonce: stateRef.current.nonce })
    const timer = win.setInterval(() => {
      dispatch({ type: 'tick', now: clock() })
      report()
    }, PRESENTER_TIMERS.wallStateIntervalMs)

    return () => {
      win.removeEventListener('message', onMessage)
      win.removeEventListener('pagehide', onPageHide)
      win.clearInterval(timer)
    }
  }, [opener, staffOrigin, registry, includeTestScreens, clock, dispatch, post, win])

  // Report every change straight away so the provider's view follows the wall within the latency.
  const showingKey = JSON.stringify([state.nonce, wallShowing(state)])
  useEffect(() => {
    if (opener == null || stateRef.current.nonce == null) return
    post({
      v: 1,
      type: 'state',
      nonce: stateRef.current.nonce,
      showing: wallShowing(stateRef.current),
    })
  }, [showingKey, opener, post])

  const content = state.content
  const screen =
    content.kind === 'live'
      ? findPresentable(registry, content.screenKey, { includeTestScreens })
      : null

  // A live screen the registry no longer offers is not what we draw, so the report must say neutral.
  useEffect(() => {
    if (content.kind === 'live' && screen == null) dispatch({ type: 'screenFailed' })
  }, [content, screen, dispatch])

  return (
    <div style={wallRootStyle} data-testid="wall-root">
      {content.kind === 'live' && screen != null ? (
        <LiveFrame label={content.label}>
          <ScreenErrorBoundary
            key={`${content.screenKey}`}
            onError={() => dispatch({ type: 'screenFailed' })}
          >
            <ScreenBody screen={screen} viewModel={content.viewModel as never} />
          </ScreenErrorBoundary>
        </LiveFrame>
      ) : (
        <NeutralScreen>
          {shouldShowPairingMarker(state) && state.marker != null ? (
            <PairingMarker marker={state.marker} />
          ) : null}
        </NeutralScreen>
      )}
    </div>
  )
}
