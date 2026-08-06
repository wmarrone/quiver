import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'

/**
 * On pathname change (after the initial mount), move focus into `#main-content`
 * and reset its scroll. Skips when a hash is present so HashScrollTo can own
 * scroll behavior without fighting this reset. Hash is read from a ref (not a
 * dependency) so scroll-spy hash updates do not re-run the effect.
 */
export function RouteFocusReset() {
  const { pathname, hash } = useLocation()
  const hashRef = useRef(hash)
  hashRef.current = hash
  const isFirstPath = useRef(true)

  useEffect(() => {
    if (isFirstPath.current) {
      isFirstPath.current = false
      return
    }
    const currentHash = hashRef.current
    if (currentHash !== '' && currentHash !== '#') return

    const main = document.getElementById('main-content')
    if (main == null) return
    main.scrollTop = 0
    main.focus({ preventScroll: true })
  }, [pathname])

  return null
}
