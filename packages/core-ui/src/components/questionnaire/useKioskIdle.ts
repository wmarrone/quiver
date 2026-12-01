import { useCallback, useEffect, useRef } from 'react'
import { kioskIdleMs, kioskSessionEnded } from './kioskSession.js'

/** Resets on user input only. Refetches do not reset a running timer. */
export function useKioskIdle(
  active: boolean,
  onIdle: () => void,
  idleMs = kioskIdleMs(),
): {
  noteInput: () => void
} {
  const onIdleRef = useRef(onIdle)
  onIdleRef.current = onIdle
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clear = useCallback(() => {
    if (timer.current != null) clearTimeout(timer.current)
    timer.current = null
  }, [])

  const noteInput = useCallback(() => {
    if (!active) return
    clear()
    timer.current = setTimeout(() => onIdleRef.current(), idleMs)
  }, [active, clear, idleMs])

  useEffect(() => {
    if (!active) {
      clear()
      return
    }
    noteInput()
    const onUser = () => noteInput()
    window.addEventListener('pointerdown', onUser, true)
    window.addEventListener('keydown', onUser)
    window.addEventListener('scroll', onUser, true)
    return () => {
      clear()
      window.removeEventListener('pointerdown', onUser, true)
      window.removeEventListener('keydown', onUser)
      window.removeEventListener('scroll', onUser, true)
    }
  }, [active, clear, noteInput])

  return { noteInput }
}

/** Keeps Back/bfcache navigation on the neutral screen after a kiosk session ends. */
export function useKioskHistoryGuard(onStayEnded: (assignmentSlug: string) => void): void {
  const callbackRef = useRef(onStayEnded)
  callbackRef.current = onStayEnded

  useEffect(() => {
    function stay() {
      if (!kioskSessionEnded()) return
      const slug = window.location.pathname.match(/^\/g\/([^/]+)/)?.[1]
      if (slug == null || window.location.pathname.endsWith('/ended')) return
      callbackRef.current(slug)
    }
    window.addEventListener('popstate', stay)
    window.addEventListener('pageshow', stay)
    return () => {
      window.removeEventListener('popstate', stay)
      window.removeEventListener('pageshow', stay)
    }
  }, [])
}
