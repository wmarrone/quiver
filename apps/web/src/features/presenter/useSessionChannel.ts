import { useCallback, useEffect, useRef } from 'react'
import { PRESENTER_CHANNEL_NAME } from './sessionLock'

/** One session per computer: another window may ask this one to end (AC-51). */
export function useSessionChannel(endNow: () => Promise<void>): {
  requestOtherWindowEnd: () => void
} {
  const channelRef = useRef<BroadcastChannel | null>(null)
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return undefined
    const channel = new BroadcastChannel(PRESENTER_CHANNEL_NAME)
    channelRef.current = channel
    channel.onmessage = (ev: MessageEvent) => {
      if ((ev.data as { type?: unknown } | null)?.type === 'end-request') {
        void endNow()
      }
    }
    return () => {
      channel.close()
      channelRef.current = null
    }
  }, [endNow])

  const requestOtherWindowEnd = useCallback(() => {
    channelRef.current?.postMessage({ type: 'end-request' })
  }, [])

  return { requestOtherWindowEnd }
}
