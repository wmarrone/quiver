import {
  computeMapView,
  parseMapSearchParams,
  toMapSearchParams,
  type DomainFilter,
  type FocusFilter,
  type KindFilter,
  type MapFilterState,
  type MapView,
  type ReviewFilter,
  type SurfaceFilter,
} from '@/lib/definitions/mapState'
import type { DefinitionsListResponse } from '@quiver/types'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'

function decodeHashId(hash: string): string | null {
  if (hash.length <= 1) return null
  try {
    return decodeURIComponent(hash.slice(1))
  } catch {
    return null
  }
}

export type DefinitionsMapController = {
  readonly filters: MapFilterState
  readonly view: MapView | null
  readonly selectedId: string | null
  readonly whatBreaks: boolean
  setFocus: (focus: FocusFilter) => void
  setKind: (kind: KindFilter) => void
  setSurface: (surface: SurfaceFilter) => void
  setDomain: (domain: DomainFilter) => void
  setReview: (review: ReviewFilter) => void
  setSearch: (q: string) => void
  clearFilters: () => void
  selectNode: (id: string | null) => void
  setWhatBreaks: (checked: boolean) => void
}

export function useDefinitionsMapState(
  data: DefinitionsListResponse | undefined,
): DefinitionsMapController {
  const [searchParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()

  const filters = useMemo(() => parseMapSearchParams(searchParams), [searchParams])

  const [selectedId, setSelectedId] = useState<string | null>(() => decodeHashId(location.hash))
  const [whatBreaks, setWhatBreaks] = useState(false)

  const pendingRevealIdRef = useRef<string | null>(decodeHashId(location.hash))
  const pendingScrollIdRef = useRef<string | null>(null)
  const lastWrittenHashRef = useRef<string | null>(null)

  const view = useMemo(
    () => (data != null ? computeMapView(data, filters, selectedId, whatBreaks) : null),
    [data, filters, selectedId, whatBreaks],
  )

  const commitUrl = useCallback(
    (nextFilters: MapFilterState, nextSelectedId: string | null) => {
      const nextParams = toMapSearchParams(nextFilters).toString()
      const nextSearch = nextParams.length > 0 ? `?${nextParams}` : ''
      const nextHash = nextSelectedId != null ? `#${encodeURIComponent(nextSelectedId)}` : ''
      lastWrittenHashRef.current = nextSelectedId
      navigate(
        {
          pathname: location.pathname,
          search: nextSearch,
          hash: nextHash,
        },
        { replace: true },
      )
    },
    [location.pathname, navigate],
  )

  // Sync external hash changes (deep links, browser back/forward)
  useEffect(() => {
    const decoded = decodeHashId(location.hash)
    if (decoded === lastWrittenHashRef.current) {
      lastWrittenHashRef.current = null
      return
    }
    setSelectedId(decoded)
    if (decoded == null) {
      setWhatBreaks(false)
      pendingRevealIdRef.current = null
      pendingScrollIdRef.current = null
    } else {
      pendingRevealIdRef.current = decoded
    }
  }, [location.hash, location.key])

  // Reveal a hash-targeted node once data loads if current filters hide it (Decision Ledger #6)
  useEffect(() => {
    const targetId = pendingRevealIdRef.current
    if (targetId == null || view == null) return
    pendingRevealIdRef.current = null

    if (!view.graph.byId.has(targetId)) {
      setSelectedId(null)
      setWhatBreaks(false)
      return
    }

    pendingScrollIdRef.current = targetId
    if (!view.visibleIds.has(targetId)) {
      const revealedFilters: MapFilterState = {
        ...filters,
        focus: 'all',
        kind: 'all',
        surface: 'all',
        domain: 'all',
        review: 'all',
      }
      commitUrl(revealedFilters, targetId)
    }
  }, [view, filters, commitUrl])

  // Scroll newly selected node into view once rendered
  useEffect(() => {
    const targetId = pendingScrollIdRef.current
    if (targetId == null || view == null || !view.visibleIds.has(targetId)) return
    const element = document.getElementById(targetId)
    if (element == null) return
    pendingScrollIdRef.current = null
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [view, selectedId])

  const updateFilters = useCallback(
    (patch: Partial<MapFilterState>) => {
      commitUrl({ ...filters, ...patch }, selectedId)
    },
    [filters, selectedId, commitUrl],
  )

  const selectNode = useCallback(
    (id: string | null) => {
      if (id == null) {
        setSelectedId(null)
        setWhatBreaks(false)
        pendingRevealIdRef.current = null
        pendingScrollIdRef.current = null
        commitUrl(filters, null)
        return
      }

      const nextFilters: MapFilterState =
        view != null && !view.visibleIds.has(id)
          ? {
              ...filters,
              focus: 'all',
              kind: 'all',
              surface: 'all',
              domain: 'all',
              review: 'all',
            }
          : filters

      if (view != null && view.graph.downstreamImpact(id).kpis.length === 0) {
        setWhatBreaks(false)
      }

      setSelectedId(id)
      pendingRevealIdRef.current = null
      pendingScrollIdRef.current = id
      commitUrl(nextFilters, id)
    },
    [filters, view, commitUrl],
  )

  // Global Escape clears selection and resets "what breaks"
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (selectedId == null) return
      selectNode(null)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [selectedId, selectNode])

  const clearFilters = useCallback(() => {
    commitUrl(
      {
        focus: 'all',
        kind: 'all',
        surface: 'all',
        domain: 'all',
        review: 'all',
        q: '',
      },
      selectedId,
    )
  }, [selectedId, commitUrl])

  return {
    filters,
    view,
    selectedId: view?.resolvedSelectedId ?? null,
    whatBreaks,
    setFocus: useCallback((focus: FocusFilter) => updateFilters({ focus }), [updateFilters]),
    setKind: useCallback((kind: KindFilter) => updateFilters({ kind }), [updateFilters]),
    setSurface: useCallback(
      (surface: SurfaceFilter) => updateFilters({ surface }),
      [updateFilters],
    ),
    setDomain: useCallback((domain: DomainFilter) => updateFilters({ domain }), [updateFilters]),
    setReview: useCallback((review: ReviewFilter) => updateFilters({ review }), [updateFilters]),
    setSearch: useCallback((q: string) => updateFilters({ q }), [updateFilters]),
    clearFilters,
    selectNode,
    setWhatBreaks,
  }
}
