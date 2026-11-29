import { wallToProviderMessageSchema } from '@quiver/types'
import { useEffect } from 'react'
import type { ProviderEvent } from '@quiver/care-presenter'
import type { ActivePresenterSession } from './PresenterProvider'

/**
 * Inbound messages from the wall: exact origin, exact source, and the shared schema.
 * After a provider reload there is no window reference, so the first message that carries this
 * session's nonce adopts its sender (AC-60).
 */
export function useWallInbox(args: {
  careOriginRef: { current: string }
  wallRef: { current: Window | null }
  wallClosedSentRef: { current: boolean }
  sessionRef: { current: ActivePresenterSession | null }
  clock: () => number
  dispatch: (event: ProviderEvent) => void
}): void {
  const { careOriginRef, wallRef, wallClosedSentRef, sessionRef, clock, dispatch } = args
  useEffect(() => {
    const onMessage = (ev: MessageEvent): void => {
      if (ev.origin !== careOriginRef.current) return
      const s = sessionRef.current
      if (s == null) return
      const parsed = wallToProviderMessageSchema.safeParse(ev.data)
      if (!parsed.success) return
      const msg = parsed.data
      if (wallRef.current == null) {
        const carried = msg.type === 'hello' || msg.type === 'state' ? msg.nonce : null
        if (carried !== s.nonce || ev.source == null) return
        wallRef.current = ev.source as Window
      } else if (ev.source !== wallRef.current) {
        return
      }
      const now = clock()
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
  }, [careOriginRef, wallRef, wallClosedSentRef, sessionRef, clock, dispatch])
}
