import type { ProviderEvent } from '@quiver/care-presenter'
import { useEffect } from 'react'
import { isOpenPhase } from './presenterWindow'

/** The clock: session timers, plus noticing that the wall window was closed by hand. */
export function usePresenterClock(args: {
  tickMs: number
  clock: () => number
  dispatch: (event: ProviderEvent) => void
  wallRef: { current: Window | null }
  wallClosedSentRef: { current: boolean }
  phaseRef: { current: { phase: Parameters<typeof isOpenPhase>[0] } }
}): void {
  const { tickMs, clock, dispatch, wallRef, wallClosedSentRef, phaseRef } = args
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = clock()
      if (!isOpenPhase(phaseRef.current.phase)) return
      const win = wallRef.current
      if (win != null && win.closed && !wallClosedSentRef.current) {
        wallClosedSentRef.current = true
        dispatch({ type: 'wallClosed', now })
      }
      dispatch({ type: 'tick', now })
    }, tickMs)
    return () => window.clearInterval(timer)
  }, [clock, dispatch, phaseRef, tickMs, wallClosedSentRef, wallRef])
}
