import type { ReactNode } from 'react'
import type { OrgNetworkAccessEntry, OrgRelationshipResponse, OrgResponse } from '@quiver/types'

export type OrgNetworkLayoutMode = 'hierarchical' | 'force'

export type OrgNetworkFilters = {
  contexts: string[]
  depth: number
  hideDeactivated: boolean
  hipaaBaOnly: boolean
  layout: OrgNetworkLayoutMode
}

export type OrgNetworkHighlightCycle = {
  sourceOrgId: number
  targetOrgId: number
}

export type OrgNetworkGraphProps = {
  orgs: OrgResponse[]
  relationships: OrgRelationshipResponse[]
  focusOrgSlug?: string
  perspectiveOrgSlug?: string
  accessByOrgSlug?: Record<string, OrgNetworkAccessEntry>
  depth?: number
  contexts?: string[]
  layout?: OrgNetworkLayoutMode
  hideDeactivated?: boolean
  hipaaBaOnly?: boolean
  highlightCycle?: OrgNetworkHighlightCycle
  compact?: boolean
  showDepthControl?: boolean
  className?: string
  onSelectOrg?: (org: OrgResponse) => void
  onFiltersChange?: (filters: OrgNetworkFilters) => void
  renderDrawerActions?: (org: OrgResponse) => ReactNode
}

export type OrgNetworkNodeData = {
  org: OrgResponse
  /** URL `focus` param — subtle highlight for deep-linked org. */
  isFocused: boolean
  /** Org currently open in the detail sheet. */
  isDetailOpen: boolean
  access?: OrgNetworkAccessEntry
}

export type OrgNetworkEdgeData = {
  relationship: OrgRelationshipResponse
  contextKey: string
  contextName: string
  isStakeholder: boolean
  access?: OrgNetworkAccessEntry
  isCycleHighlight: boolean
}
