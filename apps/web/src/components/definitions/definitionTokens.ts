import type { FocusItemBadgeStatus } from '@quiver/definitions'
import type {
  DefinitionKind,
  DefinitionSurface,
  KpiHistoryDomain,
  ReviewStatus,
} from '@quiver/types'
import type { EdgeVisualState } from '@/lib/definitions/edgeGeometry'
import type { NodeVisualState } from '@/lib/definitions/mapState'

export type DefinitionBadgeVariant = 'secondary' | 'warning' | 'success' | 'info' | 'outline'

export const KIND_LABEL: Readonly<Record<DefinitionKind, string>> = {
  kpi: 'KPI',
  datapoint: 'Datapoint',
  rule: 'Rule',
}

export const COLUMN_ORDER: readonly DefinitionKind[] = ['kpi', 'datapoint', 'rule']

export const COLUMN_TITLE: Readonly<Record<DefinitionKind, string>> = {
  kpi: 'KPIs',
  datapoint: 'Datapoints',
  rule: 'Rules',
}

export const COLUMN_HINT: Readonly<Record<DefinitionKind, string>> = {
  kpi: 'Formulas over datapoints and other KPIs',
  datapoint: 'Facts qualified by rules',
  rule: 'What counts, when and for whom',
}

export const SURFACE_LABEL: Readonly<Record<DefinitionSurface, string>> = {
  vcp: 'VCP',
  financial: 'Financial',
}

/** Single source of truth for review-status labels across filter options, detail badges, and focus badges. */
export const REVIEW_LABEL: Readonly<Record<ReviewStatus, string>> = {
  'as-built': 'As built',
  'provisional-pending-sme': 'Provisional',
  'sme-approved': 'SME approved',
}

/** Single source of truth for review-status badge variants across detail and focus badges. */
export const REVIEW_BADGE_VARIANT: Readonly<Record<ReviewStatus, DefinitionBadgeVariant>> = {
  'as-built': 'secondary',
  'provisional-pending-sme': 'warning',
  'sme-approved': 'success',
}

export const FOCUS_BADGE_LABEL: Readonly<Record<FocusItemBadgeStatus, string>> = {
  ...REVIEW_LABEL,
  'not-yet-defined': 'Not yet defined',
}

export const FOCUS_BADGE_VARIANT: Readonly<Record<FocusItemBadgeStatus, DefinitionBadgeVariant>> = {
  ...REVIEW_BADGE_VARIANT,
  'not-yet-defined': 'secondary',
}

export const DOMAIN_LABEL: Readonly<Record<KpiHistoryDomain, string>> = {
  demand: 'demand',
  capacity: 'capacity',
  conversion: 'conversion',
  retention: 'retention',
  revenue: 'revenue',
  cash: 'cash',
  queue: 'queue',
  levers: 'levers',
}

/**
 * Verified theme-only classes from `packages/core-ui/src/styles/globals.css`.
 * Zero stock Tailwind colors; Datapoint (`pink-*` brand override) and Upstream (`--info`) stay distinct.
 */
export const KIND_ACCENT_BORDER_CLASS: Readonly<Record<DefinitionKind, string>> = {
  kpi: 'border-l-[3px] border-l-forest',
  datapoint: 'border-l-[3px] border-l-pink-600 dark:border-l-pink-400',
  rule: 'border-l-[3px] border-l-violet-600 dark:border-l-violet-400',
}

export const KIND_DOT_CLASS: Readonly<Record<DefinitionKind, string>> = {
  kpi: 'bg-forest',
  datapoint: 'bg-pink-600 dark:bg-pink-400',
  rule: 'bg-violet-600 dark:bg-violet-400',
}

export const PROVISIONAL_DOT_CLASS = 'bg-warning'

export const FOCUS_MEMBER_OUTLINE_CLASS = 'ring-1 ring-inset ring-forest'

export const SEARCH_MATCH_OUTLINE_CLASS = 'outline-2 outline-dashed outline-ring outline-offset-1'

export const NODE_STATE_CLASS: Readonly<Record<NodeVisualState, string>> = {
  default: 'border-border bg-card hover:border-ring',
  selected: 'border-foreground bg-card ring-2 ring-foreground',
  upstream: 'border-info bg-info-tint text-info-foreground',
  downstream: 'border-warning bg-warning-tint text-warning-foreground',
  broken: 'border-destructive bg-destructive-tint text-destructive',
  dimmed: 'border-border bg-card opacity-30 hover:opacity-75',
}

export const LEGEND_SWATCH_CLASS = {
  upstream: 'border-info bg-info-tint',
  downstream: 'border-warning bg-warning-tint',
  broken: 'border-destructive bg-destructive-tint',
} as const

export const EDGE_STROKE_VAR: Readonly<Record<EdgeVisualState, string>> = {
  default: 'var(--night-mist-border)',
  faint: 'var(--border)',
  upstream: 'var(--info)',
  downstream: 'var(--warning)',
  broken: 'var(--destructive)',
}

export const EDGE_STROKE_WIDTH: Readonly<Record<EdgeVisualState, number>> = {
  default: 1.25,
  faint: 1,
  upstream: 1.85,
  downstream: 1.85,
  broken: 1.85,
}
