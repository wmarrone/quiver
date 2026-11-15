import { DEFINITIONS, kpiHistoryGroup, type DefinitionUnit } from '@quiver/definitions'

const NOTE = {
  sum_of_locations: 'Sum of locations; a patient seen at two locations counts at each.',
  sum_of_practices:
    "Sum of each practice's count; patient identity is not linked across practices.",
} as const

export function activeDatabaseNote(note: string | undefined): string | null {
  if (note === 'sum_of_locations' || note === 'sum_of_practices') return NOTE[note]
  return null
}

function unitOf(id: string): DefinitionUnit | undefined {
  return DEFINITIONS.find((entry) => entry.id === id)?.unit
}

export function formatKpiValue(id: string, value: number): string {
  const unit = unitOf(id)
  const kind = kpiHistoryGroup(id)?.poolingRule.kind
  if (unit === 'cents') {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(
      value / 100,
    )
  }
  if (unit === 'dollars') {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value)
  }
  if (unit === 'percent') return `${value.toFixed(1)}%`
  if (unit === 'hours') return `${value.toFixed(1)} h`
  if (unit === 'minutes') return `${value.toFixed(0)} min`
  if (unit === 'days') return `${value.toFixed(1)} d`
  if (unit === 'count') return new Intl.NumberFormat('en-US').format(Math.round(value))
  if (kind === 'ratio') return `${value.toFixed(2)}x`
  return String(value)
}

export function yoyTone(kpiId: string, value: number | null | undefined): string | undefined {
  if (value == null || value === 0) return undefined
  const direction = kpiHistoryGroup(kpiId)?.direction
  if (direction == null || direction === 'neutral') return undefined
  const improved = direction === 'lowerIsBetter' ? value < 0 : value > 0
  return improved ? 'text-green-700' : 'text-red-700'
}

export function asOfLabel(iso: string): string {
  return iso.slice(0, 16).replace('T', ' ')
}

export function formatYoy(kind: 'percentagePoints' | 'relativeChange', value: number): string {
  if (kind === 'percentagePoints') return `${value.toFixed(1)} pp`
  return `${(value * 100).toFixed(1)}%`
}
