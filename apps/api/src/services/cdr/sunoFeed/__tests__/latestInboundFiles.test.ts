import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CdrInboundFile } from '../../../../entities/CdrInboundFile'
import { pipelineWaitFromLatestRows, type LatestInboundFileRow } from '../latestInboundFiles'

function row(
  kind: string,
  nightKey: string | null,
  importStatus: string | null,
): LatestInboundFileRow {
  return {
    nightKey,
    file: { kind, importStatus } as CdrInboundFile,
  }
}

describe('pipelineWaitFromLatestRows', () => {
  it('marks appointment parent_not_consumed when tonight’s patient is still pending', () => {
    const latest = new Map([
      ['patient', row('patient', '2026-09-15', null)],
      ['appointment', row('appointment', '2026-09-15', null)],
    ])
    expect(pipelineWaitFromLatestRows('appointment', '2026-09-15', latest)).toBe(
      'parent_not_consumed',
    )
  })

  it('does not wait when tonight’s appointment is compared to last week’s consumed patient', () => {
    const latest = new Map([
      ['patient', row('patient', '2026-09-08', 'consumed')],
      ['appointment', row('appointment', '2026-09-15', null)],
    ])
    expect(pipelineWaitFromLatestRows('appointment', '2026-09-15', latest)).toBeNull()
  })

  it('hearing_aid wait is patient_gate_closed when the CSV gate is closed', () => {
    const latest = new Map([['hearing_aid', row('hearing_aid', '2026-09-15', null)]])
    expect(
      pipelineWaitFromLatestRows('hearing_aid', '2026-09-15', latest, {
        importStatus: null,
        patientCsvImportedAt: null,
        billingIdsRemappedAt: new Date('2026-09-11T00:00:00.000Z'),
        hasBillingFacts: true,
      }),
    ).toBe('patient_gate_closed')
  })

  it('hearing_aid wait is billing_remap_pending while remap is in flight', () => {
    const latest = new Map([['hearing_aid', row('hearing_aid', '2026-09-15', null)]])
    expect(
      pipelineWaitFromLatestRows('hearing_aid', '2026-09-15', latest, {
        importStatus: null,
        patientCsvImportedAt: new Date('2026-09-08T00:00:00.000Z'),
        billingIdsRemappedAt: null,
        hasBillingFacts: true,
      }),
    ).toBe('billing_remap_pending')
  })

  it('hearing_aid wait is null after the file is consumed', () => {
    const latest = new Map([['hearing_aid', row('hearing_aid', '2026-09-15', 'consumed')]])
    expect(
      pipelineWaitFromLatestRows('hearing_aid', '2026-09-15', latest, {
        importStatus: 'consumed',
        patientCsvImportedAt: null,
        billingIdsRemappedAt: null,
        hasBillingFacts: true,
      }),
    ).toBeNull()
  })
})

describe('listLatestInboundFilesByKind query shape', () => {
  it('groups to one latest id per kind instead of loading the practice history', () => {
    const src = readFileSync(
      join(process.cwd(), 'src/services/cdr/sunoFeed/latestInboundFiles.ts'),
      'utf8',
    )
    expect(src).toContain('MAX(grouped.created_at)')
    expect(src).toContain('MAX(picked.id)')
    expect(src).toContain('groupBy(\'grouped.kind\')')
    expect(src).toContain('f.id IN')
    expect(src).not.toContain("orderBy('f.created_at'")
  })
})
