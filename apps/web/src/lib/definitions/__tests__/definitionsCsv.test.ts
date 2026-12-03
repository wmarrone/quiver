import type { DefinitionsListResponse } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import {
  DEFINITIONS_CSV_COLUMNS,
  definitionsCsvFilename,
  definitionsToCsv,
} from '../definitionsCsv'

function parseCsvRows(csv: string): string[][] {
  const withoutBom = csv.startsWith('\uFEFF') ? csv.slice(1) : csv
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false

  for (let i = 0; i < withoutBom.length; i += 1) {
    const ch = withoutBom[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (withoutBom[i + 1] === '"') {
          cell += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        cell += ch
      }
      continue
    }
    if (ch === '"') {
      inQuotes = true
      continue
    }
    if (ch === ',') {
      row.push(cell)
      cell = ''
      continue
    }
    if (ch === '\r' && withoutBom[i + 1] === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
      i += 1
      continue
    }
    cell += ch
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

const sampleResponse: DefinitionsListResponse = {
  definitionVersion: 4,
  items: [
    {
      id: 'rule.active-line',
      kind: 'rule',
      version: 1,
      label: 'Active invoice line',
      unit: 'none',
      axis: 'none',
      plainLanguage: 'Line is active, not deactivated.',
      inputs: [],
      fields: [],
      bucketDate: 'issued_at',
      completionClock: 'central',
      grain: 'line',
      effectiveDate: '2026-10-21',
      reviewStatus: 'as-built',
      surfaces: ['vcp', 'financial'],
      sources: [
        {
          origin: 'suno',
          channel: 'nightly-csv',
          area: '=Sales → Line Items',
          label: 'Line Discarded Flag',
          uiContext: 'The Delete / Discard action on a line item row inside a Suno Invoice.',
          feedKind: 'line_item',
          csvColumns: ['item_discarded_at', 'item_type'],
        },
        {
          origin: 'quiver-config',
          channel: 'quiver-native',
          area: 'Quiver → Config',
          label: 'Line Filter',
        },
      ],
    },
    {
      id: 'datapoint.haid-sale',
      kind: 'datapoint',
      version: 1,
      label: 'Hearing-aid sale',
      unit: 'count',
      axis: 'billed',
      plainLanguage: 'Sale with "hearing aid" line\nacross qualifying invoices.',
      inputs: ['rule.active-line'],
      fields: ['VcpPlannerActualsResponse.closeRateActual'],
      bucketDate: 'issued_at',
      completionClock: 'central',
      grain: 'patient',
      effectiveDate: '2026-10-21',
      reviewStatus: 'provisional-pending-sme',
      surfaces: ['vcp'],
    },
    {
      id: 'vcp.close-rate',
      kind: 'kpi',
      version: 1,
      label: 'Close rate',
      unit: 'percent',
      axis: 'booked',
      plainLanguage: '=SUM(A1:A2) formula-like description',
      inputs: ['datapoint.haid-sale'],
      fields: ['VcpPlannerActualsResponse.closeRateActual', 'ArchimedesInputs.closeRate'],
      bucketDate: 'visit',
      completionClock: 'civil',
      grain: 'patient',
      effectiveDate: '2026-10-21',
      reviewStatus: 'provisional-pending-sme',
      surfaces: ['vcp'],
      kpi: {
        domain: 'conversion',
        kpiClass: 'lagging',
        direction: 'higherIsBetter',
        lowerIsBetter: false,
        poolingKind: 'ratio',
        poolingNotes: 'Sum numerators and denominators.',
        historySource: 'monthly-snapshot',
        alignmentNotice: null,
      },
    },
  ],
  focusSets: [
    {
      id: 'performance-4-5',
      label: 'Performance 4-5',
      side: 'business',
      items: [
        {
          rank: 2,
          label: 'Help rate',
          ids: ['vcp.close-rate'],
          note: 'Share of new patients helped.',
        },
      ],
    },
  ],
}

describe('definitionsCsv', () => {
  it('serializes UTF-8 BOM CSV with exact 23 headers including sources, all rows, direct dependents, downstreamKpiCount, and focusSets', () => {
    const csv = definitionsToCsv(sampleResponse)
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv.includes('\r\n')).toBe(true)

    const rows = parseCsvRows(csv)
    expect(rows[0]).toEqual([...DEFINITIONS_CSV_COLUMNS])
    expect(rows[0]).toHaveLength(23)
    expect(rows).toHaveLength(1 + sampleResponse.items.length)

    const col = (name: (typeof DEFINITIONS_CSV_COLUMNS)[number]) =>
      DEFINITIONS_CSV_COLUMNS.indexOf(name)

    const ruleRow = rows[1]!
    expect(ruleRow[col('id')]).toBe('rule.active-line')
    expect(ruleRow[col('surfaces')]).toBe('vcp; financial')
    expect(ruleRow[col('dependents')]).toBe('datapoint.haid-sale')
    expect(ruleRow[col('downstreamKpiCount')]).toBe('1')
    expect(ruleRow[col('focusSets')]).toBe('')
    expect(ruleRow[col('sources')]).toBe(
      'Suno (nightly-csv): =Sales → Line Items / Line Discarded Flag [line_item: item_discarded_at, item_type]; Quiver config (quiver-native): Quiver → Config / Line Filter',
    )

    const kpiRow = rows[3]!
    expect(kpiRow[col('id')]).toBe('vcp.close-rate')
    expect(kpiRow[col('domain')]).toBe('conversion')
    expect(kpiRow[col('kpiClass')]).toBe('lagging')
    expect(kpiRow[col('direction')]).toBe('higherIsBetter')
    expect(kpiRow[col('poolingKind')]).toBe('ratio')
    expect(kpiRow[col('inputs')]).toBe('datapoint.haid-sale')
    expect(kpiRow[col('dependents')]).toBe('')
    expect(kpiRow[col('downstreamKpiCount')]).toBe('0')
    expect(kpiRow[col('focusSets')]).toBe('Performance 4-5 #2 Help rate')
    expect(kpiRow[col('fields')]).toBe(
      'VcpPlannerActualsResponse.closeRateActual; ArchimedesInputs.closeRate',
    )
    expect(kpiRow[col('sources')]).toBe('derived from inputs')
  })

  it('quotes commas, embedded double quotes, newlines, and formula-leading values and builds versioned filename', () => {
    const csv = definitionsToCsv(sampleResponse)
    expect(csv).toContain('"Line is active, not deactivated."')
    expect(csv).toContain('"Sale with ""hearing aid"" line\nacross qualifying invoices."')
    expect(csv).toContain("'=SUM(A1:A2) formula-like description")

    const rows = parseCsvRows(csv)
    const plainIdx = DEFINITIONS_CSV_COLUMNS.indexOf('plainLanguage')
    expect(rows[1]![plainIdx]).toBe('Line is active, not deactivated.')
    expect(rows[2]![plainIdx]).toBe('Sale with "hearing aid" line\nacross qualifying invoices.')
    expect(rows[3]![plainIdx]).toBe("'=SUM(A1:A2) formula-like description")

    expect(definitionsCsvFilename(4)).toBe('quiver-metric-definitions-v4.csv')
    expect(definitionsCsvFilename(99)).toBe('quiver-metric-definitions-v99.csv')
  })
})
