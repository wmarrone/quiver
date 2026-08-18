import type { RelationshipContextKey } from '@quiver/types'

/** Tailwind stroke / badge classes per relationship context (theme tokens only). */
export const CONTEXT_EDGE_STROKE: Record<RelationshipContextKey, string> = {
  portfolio: 'stroke-chart-1',
  support_service: 'stroke-chart-3',
  stakeholder: 'stroke-chart-5',
  holding: 'stroke-primary',
}

export const CONTEXT_CHIP_CLASS: Record<RelationshipContextKey, string> = {
  portfolio: 'bg-chart-1/15 text-chart-1 border-chart-1/40',
  support_service: 'bg-chart-3/15 text-chart-3 border-chart-3/40',
  stakeholder: 'bg-chart-5/15 text-chart-5 border-chart-5/40',
  holding: 'bg-primary/15 text-primary border-primary/40',
}
