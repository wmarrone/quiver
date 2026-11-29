const LOCK_NAME = 'quiver-presenter-session'

/** One presenter session per computer (AC-51). Without Web Locks the server's 409 still guards. */
export async function acquireSessionLock(): Promise<(() => void) | null> {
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

export const PRESENTER_CHANNEL_NAME = 'quiver-presenter'
