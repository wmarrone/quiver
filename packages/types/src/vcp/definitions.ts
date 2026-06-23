import { VCP_METRIC_FIELDS, type VcpMetricField, type VcpMetricFormat } from './metrics.js'

export type VcpPotentialLabel = 'DA VINCI' | 'DV'

export type VcpMetricDefinition = {
  field: VcpMetricField
  /** VCP_v8_mapped display title. */
  label: string
  format: VcpMetricFormat
  /** UI footer label for potential column (DA VINCI dataset vs DV). */
  potentialLabel: VcpPotentialLabel
}

export const VCP_METRIC_DEFINITIONS: readonly VcpMetricDefinition[] = [
  {
    field: 'revenue',
    label: 'ANNUAL REVENUE',
    format: 'currency',
    potentialLabel: 'DA VINCI',
  },
  {
    field: 'availableNewPatientCount',
    label: 'AV NEW',
    format: 'number',
    potentialLabel: 'DA VINCI',
  },
  {
    field: 'closeRate',
    label: 'CLOSE',
    format: 'percentage',
    potentialLabel: 'DA VINCI',
  },
  {
    field: 'averageTransactionPrice',
    label: 'ATP',
    format: 'currency',
    potentialLabel: 'DA VINCI',
  },
  {
    field: 'repurchaseRate',
    label: 'REPURCHASE',
    format: 'percentage',
    potentialLabel: 'DA VINCI',
  },
  {
    field: 'hoursAvailable',
    label: 'AVAILABLE HOURS',
    format: 'number',
    potentialLabel: 'DV',
  },
  {
    field: 'minutesSpentExisting',
    label: 'TIME ON EXISTING',
    format: 'time',
    potentialLabel: 'DV',
  },
  {
    field: 'minutesSpentNewHelped',
    label: 'TIME NEW HELPED',
    format: 'time',
    potentialLabel: 'DV',
  },
  {
    field: 'minutesSpentNewNotHelped',
    label: 'TIME NEW NOT HELPED',
    format: 'time',
    potentialLabel: 'DV',
  },
  {
    field: 'activeDatabaseCount',
    label: 'ACTIVE DATABASE',
    format: 'number',
    potentialLabel: 'DV',
  },
  {
    field: 'activeDatabaseDeclineRate',
    label: 'DECLINE',
    format: 'percentage',
    potentialLabel: 'DV',
  },
  {
    field: 'patientOppScheduledCount',
    label: 'SCHEDULED',
    format: 'number',
    potentialLabel: 'DV',
  },
  {
    field: 'patientOpportunityCount',
    label: 'OPPS',
    format: 'number',
    potentialLabel: 'DV',
  },
  {
    field: 'patientOppCompletedRate',
    label: 'SHOW RATE',
    format: 'percentage',
    potentialLabel: 'DV',
  },
  {
    field: 'patientTestedNotSoldCount',
    label: 'TNS',
    format: 'number',
    potentialLabel: 'DV',
  },
  {
    field: 'averageTechLevel',
    label: 'ATL',
    format: 'number',
    potentialLabel: 'DV',
  },
  {
    field: 'totalUnitCount',
    label: 'UNITS',
    format: 'number',
    potentialLabel: 'DV',
  },
  {
    field: 'tpaUnitCount',
    label: 'TPA',
    format: 'number',
    potentialLabel: 'DV',
  },
  {
    field: 'tpaUnitPercent',
    label: '% TPA',
    format: 'percentage',
    potentialLabel: 'DV',
  },
  {
    field: 'revenuePerHour',
    label: 'REVENUE / HOUR',
    format: 'currency',
    potentialLabel: 'DA VINCI',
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
