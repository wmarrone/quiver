import { formatVcpMinutesAsHoursMinutes } from '@/components/vcp/vcpTimeFormat'
import {
  VCP_METRIC_DEFINITION_BY_FIELD,
  type VcpMetricField,
  type VcpMetricFormat,
  type VcpMetricTriple,
  type VcpPotentialLabel,
} from '@quiver/types'

export type VcpMetricCardConfig = {
  field: VcpMetricField
  label: string
  format: VcpMetricFormat
  potentialLabel: VcpPotentialLabel
}

export type VcpCalculatorRowConfig = {
  columns: number
  cards: readonly VcpMetricField[]
}

/** Hover delay before VCP tooltips open (ms). */
export const VCP_TOOLTIP_DELAY_MS = 500

export function vcpMetricCardConfig(
  field: VcpMetricField,
  labelOverrides?: Partial<Record<VcpMetricField, string>>,
): VcpMetricCardConfig {
  const definition = VCP_METRIC_DEFINITION_BY_FIELD[field]
  return {
    field,
    label: labelOverrides?.[field] ?? definition.label,
    format: definition.format,
    potentialLabel: definition.potentialLabel,
  }
}

export function vcpInputDisplayValue(value: number | null): string {
  return value === null ? '' : String(value)
}

export function parseVcpInputValue(raw: string): number | null {
  if (raw.trim() === '') return null
  const n = parseFloat(raw)
  return Number.isFinite(n) ? n : null
}

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})

export function formatVcpValue(format: VcpMetricFormat, value: number | null = null): string {
  if (value === null) {
    switch (format) {
      case 'currency':
        return '$0'
      case 'percentage':
        return '0%'
      case 'time':
        return formatVcpMinutesAsHoursMinutes(0)
      case 'number':
        return '0'
    }
  }

  switch (format) {
    case 'currency':
      return usd.format(value)
    case 'percentage':
      return `${value}%`
    case 'time':
      return formatVcpMinutesAsHoursMinutes(value)
    case 'number':
      return value.toLocaleString('en-US')
  }
}

export function formatVcpTripleValue(
  format: VcpMetricFormat,
  triple: VcpMetricTriple,
  kind: keyof VcpMetricTriple,
): string {
  return formatVcpValue(format, triple[kind])
}

export const VCP_CALCULATOR_ROWS: readonly VcpCalculatorRowConfig[] = [
  {
    columns: 1,
    cards: ['revenue'],
  },
  {
    columns: 4,
    cards: ['availableNewPatientCount', 'closeRate', 'averageTransactionPrice', 'repurchaseRate'],
  },
  {
    columns: 6,
    cards: [
      'hoursAvailable',
      'minutesSpentExisting',
      'minutesSpentNewHelped',
      'minutesSpentNewNotHelped',
      'activeDatabaseCount',
      'activeDatabaseDeclineRate',
    ],
  },
  {
    columns: 5,
    cards: [
      'patientOppScheduledCount',
      'patientOpportunityCount',
      'patientOppCompletedRate',
      'patientTestedNotSoldCount',
      'averageTechLevel',
    ],
  },
  {
    columns: 3,
    cards: ['totalUnitCount', 'tpaUnitCount', 'tpaUnitPercent'],
  },
  {
    columns: 1,
    cards: ['revenuePerHour'],
  },
]
