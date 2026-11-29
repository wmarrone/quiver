import { useEffect, useRef } from 'react'
import type { PresentableScreen, ProviderEvent } from '@quiver/care-presenter'
import type { ActivePresenterSession } from './PresenterProvider'

/**
 * Subscribes to each screen's own data source while a session is open (C14). A change re-renders
 * the live screen in place. The presenter never names a screen key of its own.
 */
export function useScreenSources(args: {
  session: ActivePresenterSession | null
  screens: readonly PresentableScreen[]
  screenDataRef: { current: Record<string, unknown> }
  setScreenData: (data: Record<string, unknown>) => void
  dispatch: (event: ProviderEvent) => void
  clock: () => number
}): void {
  const { session, screens, screenDataRef, setScreenData, dispatch, clock } = args
  const sessionKey = session?.nonce ?? null
  const clearedFor = useRef<string | null>(null)
  useEffect(() => {
    // Screen data belongs to one session. A source that does not push on subscribe would otherwise
    // let the next session render the previous patient's data. Re-subscribing the same session
    // (a new screen list) must not throw that data away.
    if (clearedFor.current !== sessionKey) {
      clearedFor.current = sessionKey
      if (Object.keys(screenDataRef.current).length > 0) {
        screenDataRef.current = {}
        setScreenData({})
      }
    }
    if (session == null) return undefined
    const ctx = { patientSlug: session.patientSlug, visitSlug: session.visitSlug }
    const stops = screens.flatMap((screen) => {
      if (screen.dataSource == null) return []
      return [
        screen.dataSource.subscribe(ctx, (data) => {
          screenDataRef.current = { ...screenDataRef.current, [screen.key]: data }
          setScreenData(screenDataRef.current)
          dispatch({ type: 'screenDataChanged', screenKey: screen.key, now: clock() })
        }),
      ]
    })
    return () => {
      for (const stop of stops) stop()
    }
  }, [clock, dispatch, screenDataRef, screens, session, sessionKey, setScreenData])
}
