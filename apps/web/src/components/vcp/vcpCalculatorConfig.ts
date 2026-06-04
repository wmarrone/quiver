import {
  VCP_METRIC_DEFINITION_BY_FIELD,
  type VcpMetricField,
  type VcpMetricFormat,
  type VcpMetricTriple,
  type VcpProjectedLabel,
} from '@quiver/types'

export type VcpFooterVariant = 'indicators' | 'values'

export type VcpMetricCardConfig = {
  field: VcpMetricField
  label: string
  format: VcpMetricFormat
  footerVariant: VcpFooterVariant
  projectedLabel: VcpProjectedLabel
}

export type VcpCalculatorRowConfig = {
  columns: number
  cards: readonly VcpMetricField[]
}

export function vcpMetricCardConfig(field: VcpMetricField): VcpMetricCardConfig {
  const definition = VCP_METRIC_DEFINITION_BY_FIELD[field]
  return {
    field,
    label: definition.label,
    format: definition.format,
    footerVariant: field === 'revenuePerHour' ? 'values' : 'indicators',
    projectedLabel: definition.projectedLabel,
  }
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
        return '0m'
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
      return `${value}m`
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
    columns: 8,
    cards: [
      'totalAddressableMarketCount',
      'competitiveScore',
      'patientLeadCount',
      'patientScheduledCount',
      'patientOpportunityCount',
      'patientTestedNotSoldCount',
      'leakageRate',
      'averageTechLevel3Plus',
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
