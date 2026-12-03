import {
  buildDefinitionGraph,
  focusMembershipsById,
  focusSetClosure,
  orderColumnNodes,
  sameKindDepths,
  type DefinitionGraph,
  type FocusMembership,
} from '@quiver/definitions'
import {
  DEFINITION_KINDS,
  DEFINITION_SURFACES,
  FOCUS_SET_IDS,
  REVIEW_STATUSES,
  kpiHistoryDomainSchema,
  type DefinitionKind,
  type DefinitionListItem,
  type DefinitionSurface,
  type DefinitionsListResponse,
  type FocusSet,
  type FocusSetId,
  type KpiHistoryDomain,
  type ReviewStatus,
} from '@quiver/types'
import type { EdgeVisualState } from './edgeGeometry'

export type FocusFilter = 'all' | FocusSetId
export type KindFilter = 'all' | DefinitionKind
export type SurfaceFilter = 'all' | DefinitionSurface
export type DomainFilter = 'all' | KpiHistoryDomain
export type ReviewFilter = 'all' | ReviewStatus

export type MapFilterState = {
  readonly focus: FocusFilter
  readonly kind: KindFilter
  readonly surface: SurfaceFilter
  readonly domain: DomainFilter
  readonly review: ReviewFilter
  readonly q: string
}

export const DEFAULT_MAP_FILTER_STATE: MapFilterState = {
  focus: 'performance-4-5',
  kind: 'all',
  surface: 'all',
  domain: 'all',
  review: 'all',
  q: '',
}

export type NodeVisualState =
  | 'default'
  | 'selected'
  | 'upstream'
  | 'downstream'
  | 'broken'
  | 'dimmed'

export type MapEdge = {
  readonly fromId: string
  readonly toId: string
  readonly state: EdgeVisualState
}

export type MapView = {
  readonly graph: DefinitionGraph<DefinitionListItem>
  readonly membershipsById: ReadonlyMap<string, readonly FocusMembership[]>
  readonly effectiveFocus: FocusFilter
  readonly activeFocusSet: FocusSet | null
  readonly activeFocusMemberIds: ReadonlySet<string>
  readonly isEmptyFocusSet: boolean
  readonly visibleItems: readonly DefinitionListItem[]
  readonly visibleIds: ReadonlySet<string>
  readonly columns: Readonly<Record<DefinitionKind, readonly DefinitionListItem[]>>
  readonly edges: readonly MapEdge[]
  readonly catalogSearchMatchIds: ReadonlySet<string>
  readonly resolvedSelectedId: string | null
  readonly upstreamIds: ReadonlySet<string>
  readonly downstreamIds: ReadonlySet<string>
  readonly nodeStateById: ReadonlyMap<string, NodeVisualState>
  readonly availableDomains: readonly KpiHistoryDomain[]
  readonly hasActiveFacetFilters: boolean
}

const VALID_FOCUS = new Set<string>(['all', ...FOCUS_SET_IDS])
const VALID_KINDS = new Set<string>(DEFINITION_KINDS)
const VALID_SURFACES = new Set<string>(DEFINITION_SURFACES)
const VALID_DOMAINS = new Set<string>(kpiHistoryDomainSchema.options)
const VALID_REVIEWS = new Set<string>(REVIEW_STATUSES)

export function parseMapSearchParams(params: URLSearchParams): MapFilterState {
  const rawFocus = params.get('focus')
  const rawKind = params.get('kind')
  const rawSurface = params.get('surface')
  const rawDomain = params.get('domain')
  const rawReview = params.get('review')
  const rawQ = params.get('q')

  return {
    focus:
      rawFocus != null && VALID_FOCUS.has(rawFocus) ? (rawFocus as FocusFilter) : 'performance-4-5',
    kind: rawKind != null && VALID_KINDS.has(rawKind) ? (rawKind as KindFilter) : 'all',
    surface:
      rawSurface != null && VALID_SURFACES.has(rawSurface) ? (rawSurface as SurfaceFilter) : 'all',
    domain: rawDomain != null && VALID_DOMAINS.has(rawDomain) ? (rawDomain as DomainFilter) : 'all',
    review: rawReview != null && VALID_REVIEWS.has(rawReview) ? (rawReview as ReviewFilter) : 'all',
    q: rawQ ?? '',
  }
}

export function toMapSearchParams(state: MapFilterState): URLSearchParams {
  const params = new URLSearchParams()
  if (state.focus !== DEFAULT_MAP_FILTER_STATE.focus) {
    params.set('focus', state.focus)
  }
  if (state.kind !== 'all') {
    params.set('kind', state.kind)
  }
  if (state.surface !== 'all') {
    params.set('surface', state.surface)
  }
  if (state.domain !== 'all') {
    params.set('domain', state.domain)
  }
  if (state.review !== 'all') {
    params.set('review', state.review)
  }
  if (state.q.length > 0) {
    params.set('q', state.q)
  }
  return params
}

export function matchesDefinitionSearch(item: DefinitionListItem, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase()
  if (query.length === 0) return false
  const sourcesText = (item.sources ?? [])
    .map((s) =>
      [
        s.area,
        s.label,
        s.uiContext ?? '',
        s.feedKind ?? '',
        ...(s.csvColumns ?? []),
        ...(s.apiFields ?? []),
        s.note ?? '',
      ].join(' '),
    )
    .join(' ')
  const haystack =
    `${item.label} ${item.id} ${item.plainLanguage} ${item.fields.join(' ')} ${sourcesText}`.toLowerCase()
  return haystack.includes(query)
}

/**
 * Compute visible definitions, ordered columns, visible edges, search highlights,
 * and selection/what-breaks states from the API response and filter state.
 */
export function computeMapView(
  response: DefinitionsListResponse,
  state: MapFilterState,
  selectedId: string | null,
  whatBreaks: boolean,
  existingGraph?: DefinitionGraph<DefinitionListItem>,
): MapView {
  const graph = existingGraph ?? buildDefinitionGraph(response.items)
  const membershipsById = focusMembershipsById(response.focusSets, graph.byId)

  // Missing-focus-set vs empty-items rule:
  // Fall back to 'all' ONLY when the requested focus-set object is absent from response.focusSets
  // (e.g. rolling deploy). When present with empty `ids: []` items, keep it active.
  const requestedFocusSet =
    state.focus === 'all'
      ? null
      : (response.focusSets.find((focusSet) => focusSet.id === state.focus) ?? null)
  const effectiveFocus: FocusFilter =
    state.focus === 'all' ? 'all' : requestedFocusSet != null ? state.focus : 'all'
  const activeFocusSet = effectiveFocus === 'all' ? null : requestedFocusSet

  const focusClosureIds = activeFocusSet != null ? focusSetClosure(activeFocusSet, graph) : null
  const activeFocusMemberIds = new Set<string>()
  if (activeFocusSet != null) {
    for (const item of activeFocusSet.items) {
      for (const id of item.ids) {
        if (graph.byId.has(id)) {
          activeFocusMemberIds.add(id)
        }
      }
    }
  }

  const isEmptyFocusSet =
    activeFocusSet != null && focusClosureIds != null && focusClosureIds.size === 0

  const visibleItems = response.items.filter((item) => {
    if (focusClosureIds != null && !focusClosureIds.has(item.id)) return false
    if (state.kind !== 'all' && item.kind !== state.kind) return false
    if (state.surface !== 'all' && !item.surfaces.includes(state.surface)) return false
    if (state.domain !== 'all' && item.kpi?.domain !== state.domain) return false
    if (state.review !== 'all' && item.reviewStatus !== state.review) return false
    return true
  })

  const visibleIds = new Set(visibleItems.map((item) => item.id))

  // Search highlights visible nodes without hiding non-matches; chip count is over the whole catalog.
  const catalogSearchMatchIds = new Set<string>()
  if (state.q.trim().length > 0) {
    for (const item of response.items) {
      if (matchesDefinitionSearch(item, state.q)) {
        catalogSearchMatchIds.add(item.id)
      }
    }
  }

  const resolvedSelectedId = selectedId != null && graph.byId.has(selectedId) ? selectedId : null
  const upstreamIds =
    resolvedSelectedId != null ? graph.upstreamOf(resolvedSelectedId) : new Set<string>()
  const downstreamIds =
    resolvedSelectedId != null ? graph.downstreamOf(resolvedSelectedId) : new Set<string>()
  const effectiveWhatBreaks = resolvedSelectedId != null && whatBreaks

  const depths = sameKindDepths(response.items)
  const columns: Record<DefinitionKind, DefinitionListItem[]> = {
    kpi: orderColumnNodes(
      visibleItems.filter((item) => item.kind === 'kpi'),
      depths,
      activeFocusMemberIds,
    ),
    datapoint: orderColumnNodes(
      visibleItems.filter((item) => item.kind === 'datapoint'),
      depths,
      activeFocusMemberIds,
    ),
    rule: orderColumnNodes(
      visibleItems.filter((item) => item.kind === 'rule'),
      depths,
      activeFocusMemberIds,
    ),
  }

  const nodeStateById = new Map<string, NodeVisualState>()
  for (const item of visibleItems) {
    if (resolvedSelectedId == null) {
      nodeStateById.set(item.id, 'default')
    } else if (item.id === resolvedSelectedId) {
      nodeStateById.set(item.id, 'selected')
    } else if (upstreamIds.has(item.id)) {
      nodeStateById.set(item.id, 'upstream')
    } else if (downstreamIds.has(item.id)) {
      nodeStateById.set(
        item.id,
        effectiveWhatBreaks && item.kind === 'kpi' ? 'broken' : 'downstream',
      )
    } else {
      nodeStateById.set(item.id, 'dimmed')
    }
  }

  const edges: MapEdge[] = []
  for (const item of visibleItems) {
    const seenInputs = new Set<string>()
    for (const inputId of item.inputs) {
      if (seenInputs.has(inputId) || !visibleIds.has(inputId)) continue
      seenInputs.add(inputId)

      let edgeState: EdgeVisualState = 'default'
      if (resolvedSelectedId != null) {
        const inUp =
          (upstreamIds.has(inputId) || inputId === resolvedSelectedId) &&
          (upstreamIds.has(item.id) || item.id === resolvedSelectedId) &&
          inputId !== resolvedSelectedId
        const inDown =
          downstreamIds.has(item.id) &&
          (downstreamIds.has(inputId) || inputId === resolvedSelectedId)
        edgeState = inUp
          ? 'upstream'
          : inDown
            ? effectiveWhatBreaks
              ? 'broken'
              : 'downstream'
            : 'faint'
      }

      edges.push({ fromId: inputId, toId: item.id, state: edgeState })
    }
  }

  const presentDomains = new Set<KpiHistoryDomain>()
  for (const item of response.items) {
    if (item.kpi != null) presentDomains.add(item.kpi.domain)
  }
  if (state.domain !== 'all') {
    presentDomains.add(state.domain)
  }
  const availableDomains = kpiHistoryDomainSchema.options.filter((domain) =>
    presentDomains.has(domain),
  )

  const hasActiveFacetFilters =
    state.kind !== 'all' ||
    state.surface !== 'all' ||
    state.domain !== 'all' ||
    state.review !== 'all'

  return {
    graph,
    membershipsById,
    effectiveFocus,
    activeFocusSet,
    activeFocusMemberIds,
    isEmptyFocusSet,
    visibleItems,
    visibleIds,
    columns,
    edges,
    catalogSearchMatchIds,
    resolvedSelectedId,
    upstreamIds,
    downstreamIds,
    nodeStateById,
    availableDomains,
    hasActiveFacetFilters,
  }
}
