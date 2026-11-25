import type { ProviderEvent } from '@quiver/care-presenter'
import { useEffect } from 'react'
import { ACTIVITY_THROTTLE_MS, isOpenPhase } from './presenterWindow'

/**
 * Activity anywhere in Quiver counts (AC-54, AC-39). Capture phase, so a component that stops
 * propagation still counts. Noted at most once a second so typing does not re-render the tree.
 */
export function useActivityCapture(args: {
  clock: () => number
  dispatch: (event: ProviderEvent) => void
  phaseRef: { current: { phase: Parameters<typeof isOpenPhase>[0] } }
}): void {
  const { clock, dispatch, phaseRef } = args
  useEffect(() => {
    let lastNoted = 0
    const onActivity = (): void => {
      if (!isOpenPhase(phaseRef.current.phase)) return
      const now = clock()
      if (now - lastNoted < ACTIVITY_THROTTLE_MS) return
      lastNoted = now
      dispatch({ type: 'activity', now })
    }
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const
    for (const name of events) {
      window.addEventListener(name, onActivity, { capture: true, passive: true })
    }
    return () => {
      for (const name of events) window.removeEventListener(name, onActivity, { capture: true })
    }
  }, [clock, dispatch, phaseRef])
}
