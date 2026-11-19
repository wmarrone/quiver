import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { checkNumericObject } from './numericObject.js'
import { loadMap } from '../map/loadMap.js'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..')
const TABLE = 'rpt_org_location_monthly_kpi_snapshot'

/** Every field on MonthlyKpiPrimitives. A shorter list would hide a deleted count. */
const PRIMITIVE_FIELDS = [
  'revenueCents',
  'totalUnits',
  'tpaUnits',
  'atpWeightedCents',
  'atpShareSum',
  'atpPrivateWeightedCents',
  'atpPrivateShareSum',
  'tpaFitCents',
  'tpaFitCount',
  'tpaAddlCents',
  'hours',
  'usedMinutes',
  'existingMinutes',
  'existingPatients',
  'newHelpedMinutes',
  'newHelpedPatients',
  'newNotHelpedMinutes',
  'newNotHelpedPatients',
  'tpaHelpedMinutes',
  'tpaHelpedPatients',
  'newPatientCount',
  'repurchaseOppCount',
  'newCohort',
  'repurchaseCohort',
  'activeDatabase',
  'declineFellOut',
  'declinePriorActive',
  'closeNewPatientCount',
  'closeClosedCount',
  'channelNewTpaCount',
  'channelNewPrivateCount',
  'channelBookedTpaSoldPrivateCount',
  'channelBookedPrivateSoldTpaCount',
  'channelBookedTpaClosedCount',
  'channelPrivate',
  'channelTpa',
  'repurchaseRateOppCount',
  'repurchasedCount',
  'tnsCount',
  'oppScheduledCount',
  'oppScheduledCompletedCount',
  'opportunityCount',
  'testApptScheduledCount',
  'testApptKeptCount',
  'testApptNoShowCount',
  'testApptCanceledCount',
  'opportunisticOppCount',
  'opportunisticOppClosedCount',
  'closeReversalNewCount',
  'closeReversalOpportunisticCount',
  'closeReversalRepurchaseCount',
  'closeReversalBookedTpaCount',
  'closeReversalBookedTpaBilledPrivateCount',
  'closeReversalBookedPrivateBilledTpaCount',
  'adjustmentNullLinkCount',
  'invoicedCents',
  'deliveredCents',
  'deliveredUnverifiedCents',
  'collectedCents',
  'adjustmentCents',
  'draftPaymentCents',
  'refundCents',
  'activeDatabasePracticeDistinct',
] as const

function primitiveNames(source: string): string[] {
  const start = source.indexOf('export type MonthlyKpiPrimitives = {')
  if (start < 0) throw new Error('MonthlyKpiPrimitives was not found')
  const end = source.indexOf('\n}', start)
  const names: string[] = []
  for (const line of source.slice(start, end).split('\n')) {
    const named = /^\s+([A-Za-z0-9]+)\??:\s*number\b/.exec(line)
    if (named?.[1] != null) {
      names.push(named[1])
      continue
    }
    const trimmed = line.trim()
    if (
      trimmed === '' ||
      trimmed.startsWith('/**') ||
      trimmed.startsWith('*') ||
      trimmed.endsWith('{')
    ) {
      continue
    }
    throw new Error(`KPI primitive is not a number: ${trimmed}`)
  }
  return names
}

describe('KPI history snapshot stays a safe numeric table', () => {
  it('loads the numeric shape from key_path_remap and rejects a non-numeric child', () => {
    const loaded = loadMap(join(repoRoot, 'infra/ops/sanitize/classification-map.yaml'))
    const rows = loaded.map.entries.filter((entry) => entry.table === TABLE)
    expect(
      rows.some(
        (entry) => entry.class === 'safe' && entry.column === undefined && entry.path === undefined,
      ),
    ).toBe(true)
    expect(rows.filter((entry) => entry.column === 'primitives')).toEqual([])
    const shape = rows.filter((entry) => entry.path === 'primitives')
    expect(shape).toHaveLength(1)
    expect(shape[0]).toMatchObject({ action: 'keep', shape: 'numeric_object' })
    expect(rows.find((entry) => entry.column === 'id')?.remap_format).toBe('surrogate_int')
    expect(rows.find((entry) => entry.column === 'org_id')?.remap_format).toBe('surrogate_int')
    expect(rows.find((entry) => entry.column === 'location_id')?.remap_format).toBe(
      'sentinel_location',
    )
    const names = primitiveNames(
      readFileSync(
        join(repoRoot, 'apps/api/src/entities/RptOrgLocationMonthlyKpiSnapshot.ts'),
        'utf8',
      ),
    )
    expect(names).toEqual([...PRIMITIVE_FIELDS])
    const bag: Record<string, unknown> = { revenueCents: 1, label: 'not-a-count' }
    const dropped: string[] = []
    checkNumericObject(
      bag,
      TABLE,
      'primitives',
      () => false,
      (key) => dropped.push(key),
    )
    expect(dropped).toEqual(['label'])
    expect(bag).toEqual({ revenueCents: 1 })
    expect(JSON.stringify(bag)).not.toContain('not-a-count')
  })
})
