import { useCallback, useEffect, useRef } from 'react'
import { kioskIdleMs } from './kioskSession.js'

/** Resets on `noteInput` only. Mounting or a refetch does not reset a running timer. */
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
