import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadMap } from '../map/loadMap.js'
import { plannerPrimitiveFields, type PrimitiveField } from './plannerPrimitiveFields.js'

const STALE = ['atpInvoiceCount', 'atpPrivateInvoiceCount', 'atpPrivateTotalCents', 'atpTotalCents']

const ADDED = [
  'atpShareSum',
  'atpWeightedCents',
  'atpPrivateShareSum',
  'atpPrivateWeightedCents',
  'adjustmentNullLinkCount',
  'closeReversalNewCount',
  'closeReversalOpportunisticCount',
  'closeReversalRepurchaseCount',
  'closeReversalBookedTpaCount',
  'closeReversalBookedTpaBilledPrivateCount',
  'closeReversalBookedPrivateBilledTpaCount',
]

function fieldsFrom(source: string): PrimitiveField[] {
  const dir = mkdtempSync(join(tmpdir(), 'planner-fields-'))
  try {
    const file = join(dir, 'sample.ts')
    writeFileSync(file, source)
    return plannerPrimitiveFields(file)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('PlannerPrimitives stays a numeric object', () => {
  it('fails when a field is not a number, a number array, or monthKeys', () => {
    const fields = plannerPrimitiveFields()
    const names = fields.map((field) => field.name)
    expect(names).toEqual(expect.arrayContaining([...ADDED, 'monthKeys']))
    for (const name of STALE) expect(names).not.toContain(name)
    for (const field of fields) {
      if (field.name === 'monthKeys') {
        expect(field.kind, 'monthKeys is calendar labels and stays its own map entry').toBe(
          'string[]',
        )
        continue
      }
      expect(
        field.kind,
        `${field.name} is not a number or number[]. Update the sanitize map.`,
      ).toMatch(/^(?:number|number\[\])$/)
    }
  })

  it('classifies a string, a nested value, and a non-number array as other', () => {
    expect(
      fieldsFrom(`export type PlannerPrimitives = {
        label: string
        flags: boolean[]
        bare
        counts: number
        call(): void
      }`),
    ).toEqual([
      { name: 'label', kind: 'other' },
      { name: 'flags', kind: 'other' },
      { name: 'bare', kind: 'other' },
      { name: 'counts', kind: 'number' },
    ])
    expect(() => fieldsFrom('export type PlannerPrimitives = Record<string, number>')).toThrow(
      /PlannerPrimitives type literal was not found/,
    )
  })

  it('marks the snapshot safe and does not list primitive paths', () => {
    const loaded = loadMap(fileURLToPath(new URL('../../classification-map.yaml', import.meta.url)))
    const rows = loaded.map.entries.filter(
      (entry) => entry.table === 'rpt_org_planner_metric_snapshot',
    )
    expect(rows.some((entry) => entry.class === 'safe' && entry.path === undefined)).toBe(true)
    expect(rows.filter((entry) => entry.path !== undefined)).toEqual([])
  })
})
