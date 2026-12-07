import { describe, expect, it } from 'vitest'
import { SUNO_FEED_CAPTURE_KINDS as TYPES_FEED_CAPTURE_KINDS } from '@quiver/types'
import { SUNO_FEED_CAPTURE_KINDS } from '../kinds'
import { INGEST_EDGES } from '../graph'
import {
  feedImportOrder,
  harvestRunnerKindEdges,
  harvestRunnerOrder,
  metadataHarvestOrder,
  orderSatisfiesEdges,
} from '../topo'
import {
  PENDING_AGES_TO_GAP_MS,
  agePendingWindows,
  canConsumeWindow,
  fileApplyOutcome,
  isPatientCsvGateOpen,
  parentFileWait,
  patientCsvGateShouldOpen,
  softCatalogMissClosesPatientCsvGate,
} from '../fileWaits'

const TODAYS_RUNNER_KINDS = [
  'clinic',
  'ehr_user',
  'appointment_type',
  'tag',
  'managed_care_plan',
  'referral_source',
  'patient',
  'patient_policy',
  'visit',
  'device',
  'line_item',
  'intake_submission',
] as const

describe('ingest graph', () => {
  it('is acyclic and feedImportOrder satisfies every declared edge', () => {
    expect(orderSatisfiesEdges(feedImportOrder, INGEST_EDGES)).toBe(true)
    expect(feedImportOrder).toContain('hearing_aid')
    expect(feedImportOrder).toContain('sale')
    expect(feedImportOrder).toContain('noah_clinical')
  })

  it('harvestRunnerOrder is today’s eleven kinds plus required edges, not a permutation lock', () => {
    expect(new Set(harvestRunnerOrder)).toEqual(new Set(TODAYS_RUNNER_KINDS))
    expect(harvestRunnerOrder).not.toContain('hearing_aid')
    expect(harvestRunnerOrder).not.toContain('noah_clinical')
    expect(orderSatisfiesEdges(harvestRunnerOrder, harvestRunnerKindEdges)).toBe(true)

    for (const meta of metadataHarvestOrder) {
      expect(harvestRunnerOrder.indexOf(meta)).toBeLessThan(harvestRunnerOrder.indexOf('patient'))
    }
    expect(harvestRunnerOrder.indexOf('patient')).toBeLessThan(harvestRunnerOrder.indexOf('visit'))
    expect(harvestRunnerOrder.indexOf('patient')).toBeLessThan(harvestRunnerOrder.indexOf('device'))
    expect(harvestRunnerOrder.indexOf('patient')).toBeLessThan(
      harvestRunnerOrder.indexOf('line_item'),
    )
    expect(harvestRunnerOrder.indexOf('patient')).toBeLessThan(
      harvestRunnerOrder.indexOf('intake_submission'),
    )
    expect(harvestRunnerOrder.indexOf('visit')).toBeLessThan(
      harvestRunnerOrder.indexOf('intake_submission'),
    )
  })

  it('reserves feed capture kinds from @quiver/types, not a copied literal', () => {
    expect(SUNO_FEED_CAPTURE_KINDS).toBe(TYPES_FEED_CAPTURE_KINDS)
    expect([...SUNO_FEED_CAPTURE_KINDS]).toEqual(['patient_feed', 'visit_feed', 'line_item_feed'])
  })

  it('marks patient-dependent API kinds as the named csv gate, not parent-row', () => {
    const gateChildren = ['policy', 'device', 'hearing_aid', 'noah_clinical', 'sale_item'] as const
    for (const to of gateChildren) {
      const edge = INGEST_EDGES.find((e) => e.from === 'patient' && e.to === to)
      expect(edge?.wait).toBe('patient_csv_imported_at')
    }
    expect(INGEST_EDGES.find((e) => e.from === 'patient' && e.to === 'appointment')?.wait).toBe(
      'parent_row',
    )
    expect(INGEST_EDGES.find((e) => e.from === 'sale' && e.to === 'line_item')?.wait).toBe(
      'parent_row',
    )
    expect(INGEST_EDGES.find((e) => e.from === 'clinic' && e.to === 'patient')?.wait).toBeNull()
    expect(INGEST_EDGES.find((e) => e.from === 'sale' && e.to === 'hearing_aid')).toBeUndefined()
  })
})

describe('file-level waits', () => {
  it('gate opens only on ≥1 applied patient.csv row, not a header-only drop or nonempty CDR', () => {
    expect(patientCsvGateShouldOpen(0)).toBe(false)
    expect(patientCsvGateShouldOpen(1)).toBe(true)
    expect(isPatientCsvGateOpen(null)).toBe(false)
    expect(isPatientCsvGateOpen(new Date('2026-09-08T04:00:00.000Z'))).toBe(true)
    expect(softCatalogMissClosesPatientCsvGate()).toBe(false)
  })

  it('parent wait proceeds when the parent window is missing, consumed, or gap', () => {
    expect(parentFileWait(null)).toBe('proceed')
    expect(parentFileWait('pending')).toBe('wait')
    expect(parentFileWait('consumed')).toBe('proceed')
    expect(parentFileWait('gap')).toBe('proceed')
  })

  it('does not consume a newer window while an older pending window remains', () => {
    const kind = 'line_item'
    const older = new Date('2026-09-01T00:00:00.000Z')
    const newer = new Date('2026-09-02T00:00:00.000Z')
    expect(
      canConsumeWindow([{ kind, windowFrom: older, status: 'pending' }], {
        kind,
        windowFrom: newer,
      }),
    ).toBe(false)
    expect(
      canConsumeWindow([{ kind, windowFrom: older, status: 'consumed' }], {
        kind,
        windowFrom: newer,
      }),
    ).toBe(true)
    expect(
      canConsumeWindow([{ kind, windowFrom: older, status: 'gap' }], { kind, windowFrom: newer }),
    ).toBe(true)
  })

  it('ages pending windows to gap after 14 days from the night key', () => {
    expect(PENDING_AGES_TO_GAP_MS).toBe(14 * 24 * 60 * 60 * 1000)
    const windowFrom = new Date('2026-01-01T00:00:00.000Z')
    expect(
      agePendingWindows(
        [{ kind: 'sale', windowFrom, status: 'pending' }],
        new Date(windowFrom.getTime() + PENDING_AGES_TO_GAP_MS - 1),
      )[0]?.status,
    ).toBe('pending')
    expect(
      agePendingWindows(
        [{ kind: 'sale', windowFrom, status: 'pending' }],
        new Date(windowFrom.getTime() + PENDING_AGES_TO_GAP_MS),
      )[0]?.status,
    ).toBe('gap')
  })

  it('one orphaned row does not defer a whole file', () => {
    expect(fileApplyOutcome({ rowCount: 10, hardEdgeMisses: 1 })).toEqual({
      applied: 9,
      windowConsumed: false,
    })
    expect(fileApplyOutcome({ rowCount: 10, hardEdgeMisses: 0 })).toEqual({
      applied: 10,
      windowConsumed: true,
    })
    expect(fileApplyOutcome({ rowCount: 10, hardEdgeMisses: 1, rowErrors: 2 })).toEqual({
      applied: 7,
      windowConsumed: false,
    })
    expect(fileApplyOutcome({ rowCount: 10, hardEdgeMisses: 0, rowErrors: 2 })).toEqual({
      applied: 8,
      windowConsumed: true,
    })
  })
})
