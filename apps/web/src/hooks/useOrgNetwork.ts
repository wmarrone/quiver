import { useApiClient } from '@/providers/ApiClientProvider'
import type { OrgNetworkQuery } from '@quiver/api-client'
import type { OrgNetworkResponse } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { RELATIONSHIP_CONTEXTS } from '@quiver/types'
import type {
  OrgNetworkFilters,
  OrgNetworkLayoutMode,
} from '@quiver/core-ui/components/org-network-graph'

const STALE_MS = 30_000

const ALL_CONTEXT_KEYS = RELATIONSHIP_CONTEXTS.map((c) => c.key)

export type OrgNetworkUrlState = {
  focus?: string
  depth: number
  contexts: string[]
  perspective?: string
  hipaaBaOnly: boolean
  hideDeactivated: boolean
  layout: OrgNetworkLayoutMode
}

function parseContexts(raw: string | null): string[] {
  if (raw == null || raw === '') {
    return ALL_CONTEXT_KEYS
  }
  const keys = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return keys.length > 0 ? keys : ALL_CONTEXT_KEYS
}

export function parseOrgNetworkSearchParams(params: URLSearchParams): OrgNetworkUrlState {
  const depthRaw = params.get('depth')
  const depth = depthRaw != null ? Math.min(5, Math.max(1, Number(depthRaw) || 3)) : 3
  return {
    focus: params.get('focus') ?? undefined,
    depth,
    contexts: parseContexts(params.get('contexts')),
    perspective: params.get('perspective') ?? undefined,
    hipaaBaOnly: params.get('phiOnly') === 'true',
    hideDeactivated: params.get('hideDeactivated') !== 'false',
    layout: params.get('layout') === 'force' ? 'force' : 'hierarchical',
  }
}

export function orgNetworkUrlStateToQuery(state: OrgNetworkUrlState): OrgNetworkQuery {
  const allContexts =
    state.contexts.length === ALL_CONTEXT_KEYS.length &&
    ALL_CONTEXT_KEYS.every((k) => state.contexts.includes(k))
  return {
    depth: state.depth,
    contexts: allContexts ? undefined : state.contexts.join(','),
    perspective: state.perspective,
    includeDeactivated: !state.hideDeactivated,
    hipaaBaOnly: state.hipaaBaOnly,
  }
}

export function useOrgNetworkUrlState(): [
  OrgNetworkUrlState,
  (patch: Partial<OrgNetworkUrlState>) => void,
] {
  const [searchParams, setSearchParams] = useSearchParams()
  const state = useMemo(() => parseOrgNetworkSearchParams(searchParams), [searchParams])

  const setState = useCallback(
    (patch: Partial<OrgNetworkUrlState>) => {
      const next = { ...state, ...patch }
      const p = new URLSearchParams()
      if (next.focus != null) {
        p.set('focus', next.focus)
      }
      p.set('depth', String(next.depth))
      const allContexts =
        next.contexts.length === ALL_CONTEXT_KEYS.length &&
        ALL_CONTEXT_KEYS.every((k) => next.contexts.includes(k))
      if (!allContexts) {
        p.set('contexts', next.contexts.join(','))
      }
      if (next.perspective != null) {
        p.set('perspective', next.perspective)
      }
      if (next.hipaaBaOnly) {
        p.set('phiOnly', 'true')
      }
      if (!next.hideDeactivated) {
        p.set('hideDeactivated', 'false')
      }
      if (next.layout === 'force') {
        p.set('layout', 'force')
      }
      setSearchParams(p, { replace: true })
    },
    [state, setSearchParams],
  )

  return [state, setState]
}

export function useWholeOrgNetwork(query: OrgNetworkQuery) {
  const client = useApiClient()
  return useQuery({
    queryKey: ['orgNetwork', 'whole', query],
    queryFn: () => client.orgs.getNetwork(query),
    staleTime: STALE_MS,
  })
}

export function useOrgSubnetwork(orgSlug: string | undefined, query: OrgNetworkQuery) {
  const client = useApiClient()
  return useQuery({
    queryKey: ['orgNetwork', 'sub', orgSlug, query],
    queryFn: () => client.orgs.getOrgNetwork(orgSlug!, query),
    enabled: orgSlug != null,
    staleTime: STALE_MS,
  })
}

export function filtersFromUrl(state: OrgNetworkUrlState): OrgNetworkFilters {
  return {
    contexts: state.contexts,
    depth: state.depth,
    hideDeactivated: state.hideDeactivated,
    hipaaBaOnly: state.hipaaBaOnly,
    layout: state.layout,
  }
}

export type { OrgNetworkResponse }
