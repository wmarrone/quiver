/**
 * Ids dropped from the catalog. Agents and history fail closed on these.
 * The generated metric-definitions page renders this list, so a hand-written
 * note would be overwritten.
 */
export type RemovedDefinitionId = {
  id: string
  oldLabel: string
  removedInVersion: 3
  /** The id that now owns the meaning, or null when the id was retired. */
  replacement: string | null
}

export const REMOVED_DEFINITION_IDS: readonly RemovedDefinitionId[] = [
  {
    id: 'vcp.revenue-dollars',
    oldLabel: 'Revenue (dollars)',
    removedInVersion: 3,
    replacement: 'vcp.revenue-cents',
  },
  {
    id: 'vcp.new-patient-channel-series',
    oldLabel: 'New patients by booked channel',
    removedInVersion: 3,
    replacement: 'vcp.new-patients',
  },
  {
    id: 'rule.excluded-invoice-statuses',
    oldLabel: 'Excluded invoice statuses',
    removedInVersion: 3,
    replacement: 'rule.countable-invoice',
  },
  {
    id: 'rule.new-patient-membership',
    oldLabel: 'New-patient membership',
    removedInVersion: 3,
    replacement: null,
  },
]
