import { VCP_METRIC_FIELDS, type VcpMetricField, type VcpMetricFormat } from './metrics.js'

export type VcpProjectedLabel = 'DA VINCI' | 'DV'

export type VcpMetricDefinition = {
  field: VcpMetricField
  /** VCP_v8_mapped display title. */
  label: string
  format: VcpMetricFormat
  /** UI footer label for projected column (legacy: DA VINCI vs DV). */
  projectedLabel: VcpProjectedLabel
}

export const VCP_METRIC_DEFINITIONS: readonly VcpMetricDefinition[] = [
  {
    field: 'revenue',
    label: 'ANNUAL REVENUE',
    format: 'currency',
    projectedLabel: 'DA VINCI',
  },
  {
    field: 'availableNewPatientCount',
    label: 'AV NEW ACT',
    format: 'number',
    projectedLabel: 'DA VINCI',
  },
  {
    field: 'closeRate',
    label: 'CLOSE',
    format: 'percentage',
    projectedLabel: 'DA VINCI',
  },
  {
    field: 'averageTransactionPrice',
    label: 'ATP',
    format: 'currency',
    projectedLabel: 'DA VINCI',
  },
  {
    field: 'repurchaseRate',
    label: 'REP',
    format: 'percentage',
    projectedLabel: 'DA VINCI',
  },
  {
    field: 'hoursAvailable',
    label: 'AVAILABLE HOURS',
    format: 'number',
    projectedLabel: 'DV',
  },
  {
    field: 'minutesSpentExisting',
    label: 'TIME ON EXISTING',
    format: 'time',
    projectedLabel: 'DV',
  },
  {
    field: 'minutesSpentNewHelped',
    label: 'TIME NEW HELPED',
    format: 'time',
    projectedLabel: 'DV',
  },
  {
    field: 'minutesSpentNewNotHelped',
    label: 'TIME NEW NOT HELPED',
    format: 'time',
    projectedLabel: 'DV',
  },
  {
    field: 'activeDatabaseCount',
    label: 'ACTIVE DATABASE',
    format: 'number',
    projectedLabel: 'DV',
  },
  {
    field: 'activeDatabaseDeclineRate',
    label: 'ANNUAL DECLINE',
    format: 'percentage',
    projectedLabel: 'DV',
  },
  {
    field: 'totalAddressableMarketCount',
    label: 'TAM',
    format: 'number',
    projectedLabel: 'DV',
  },
  {
    field: 'competitiveScore',
    label: 'COMP SCORE',
    format: 'percentage',
    projectedLabel: 'DV',
  },
  {
    field: 'patientLeadCount',
    label: 'LEADS',
    format: 'number',
    projectedLabel: 'DV',
  },
  {
    field: 'patientScheduledCount',
    label: 'SCHEDULED',
    format: 'number',
    projectedLabel: 'DV',
  },
  {
    field: 'patientOpportunityCount',
    label: 'OPPS',
    format: 'number',
    projectedLabel: 'DV',
  },
  {
    field: 'patientTestedNotSoldCount',
    label: 'TNS',
    format: 'number',
    projectedLabel: 'DV',
  },
  {
    field: 'leakageRate',
    label: 'LEAKAGE',
    format: 'percentage',
    projectedLabel: 'DV',
  },
  {
    field: 'averageTechLevel3Plus',
    label: '3+ ATL',
    format: 'number',
    projectedLabel: 'DV',
  },
  {
    field: 'totalUnitCount',
    label: 'UNITS',
    format: 'number',
    projectedLabel: 'DV',
  },
  {
    field: 'tpaUnitCount',
    label: 'TPA',
    format: 'number',
    projectedLabel: 'DV',
  },
  {
    field: 'tpaUnitPercent',
    label: '% TPA',
    format: 'percentage',
    projectedLabel: 'DV',
  },
  {
    field: 'revenuePerHour',
    label: 'REVENUE / HOUR',
    format: 'currency',
    projectedLabel: 'DA VINCI',
  },
] as const

function buildDefinitionByField(): Record<VcpMetricField, VcpMetricDefinition> {
  const byField = {} as Record<VcpMetricField, VcpMetricDefinition>
  for (const definition of VCP_METRIC_DEFINITIONS) {
    byField[definition.field] = definition
  }
  for (const field of VCP_METRIC_FIELDS) {
    if (!byField[field]) {
      throw new Error(`Missing VCP metric definition for field: ${field}`)
    }
  }
  return byField
}

export const VCP_METRIC_DEFINITION_BY_FIELD = buildDefinitionByField()
