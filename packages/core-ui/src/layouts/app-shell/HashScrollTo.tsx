import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { scrollToHashId } from './hash-scroll'

/**
 * On route entry (pathname change), scroll to the location hash if present.
 * In-page hash clicks are handled by nav `onClick` — hash is not a dependency,
 * so scroll-spy hash updates do not yank the viewport.
 */
export function HashScrollTo() {
  const { pathname, hash } = useLocation()
  const hashRef = useRef(hash)
  hashRef.current = hash

  useEffect(() => {
    const target = hashRef.current
    if (target === '' || target === '#') return

    let attempts = 0
    let timer = 0

    const tryScroll = () => {
      if (scrollToHashId(target, 'smooth')) return
      if (attempts++ < 20) {
        timer = window.setTimeout(tryScroll, 50)
      }
    }

    timer = window.setTimeout(tryScroll, 0)
    return () => window.clearTimeout(timer)
  }, [pathname])

  return null
}
