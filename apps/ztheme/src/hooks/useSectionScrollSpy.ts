import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/**
 * Keeps the URL hash in sync with the section currently near the top of the
 * viewport so hash-based sidebar nav can highlight as the page scrolls.
 *
 * Uses viewport coordinates (not a specific scroll container) and a capture-phase
 * scroll listener so it works whether the window or an overflow ancestor scrolls.
 */
export function useSectionScrollSpy(
  sectionIds: readonly string[],
  options?: {
    /** Map a section id to the hash written to the URL (default: identity). */
    hashForSection?: (sectionId: string) => string
    /** Distance from the top of the viewport used as the active line. */
    offsetPx?: number
  },
) {
  const navigate = useNavigate()
  const location = useLocation()
  const locationRef = useRef(location)
  locationRef.current = location

  const hashForSectionRef = useRef(options?.hashForSection)
  hashForSectionRef.current = options?.hashForSection

  const offsetPx = options?.offsetPx ?? 112
  const sectionKey = sectionIds.join('\0')

  useEffect(() => {
    const ids = sectionKey === '' ? [] : sectionKey.split('\0')
    if (ids.length === 0) return

    let cancelled = false
    let ticking = false
    let rafSetup = 0

    const readActive = (): string | null => {
      let current: string | null = null
      for (const id of ids) {
        const el = document.getElementById(id)
        if (el == null) continue
        if (el.getBoundingClientRect().top <= offsetPx) current = id
      }
      return current ?? ids[0] ?? null
    }

    const sync = () => {
      ticking = false
      if (cancelled) return

      const sectionId = readActive()
      if (sectionId == null) return

      const nextHash = (hashForSectionRef.current ?? ((id: string) => id))(sectionId)
      const { pathname, search, hash } = locationRef.current
      if (hash.replace(/^#/, '') === nextHash) return

      navigate(
        { pathname, search, hash: `#${nextHash}` },
        { replace: true, preventScrollReset: true },
      )
    }

    const onScrollOrResize = () => {
      if (ticking) return
      ticking = true
      requestAnimationFrame(sync)
    }

    const attach = () => {
      if (cancelled) return
      const ready = ids.every((id) => document.getElementById(id) != null)
      if (!ready) {
        rafSetup = requestAnimationFrame(attach)
        return
      }

      sync()
      // capture: true catches scrolls on overflow ancestors, not just window
      window.addEventListener('scroll', onScrollOrResize, { capture: true, passive: true })
      window.addEventListener('resize', onScrollOrResize, { passive: true })
    }

    attach()

    return () => {
      cancelled = true
      cancelAnimationFrame(rafSetup)
      window.removeEventListener('scroll', onScrollOrResize, { capture: true })
      window.removeEventListener('resize', onScrollOrResize)
    }
  }, [sectionKey, offsetPx, navigate])
}
