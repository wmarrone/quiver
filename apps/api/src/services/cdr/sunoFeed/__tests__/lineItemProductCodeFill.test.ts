import { describe, expect, it } from 'vitest'
import {
  SUNO_PRODUCT_SUBTYPES,
  SUNO_PRODUCT_TYPES,
  sunoProductSubtypeLabelToCode,
  sunoProductTypeLabelToCode,
} from '../../../../cdr/adapters/suno/sunoCodeSets'
import {
  lineItemSubtypeCodeFillSql,
  lineItemTypeCodeFillSql,
} from '../lineItemProductCodeFill'

/**
 * Reads WHEN branches out of the generated UPDATE. A dropped label fails here
 * even if the TypeScript mapper still knows that label.
 */
function caseResult(
  sql: string,
  labelColumn: 'item_type' | 'item_subtype',
  raw: string | null | undefined,
): string | null {
  if (raw == null) return null
  const label = raw.trim()
  if (label.length === 0) return null
  const pattern = new RegExp(
    `WHEN TRIM\\(\\\`${labelColumn}\\\`\\) COLLATE utf8mb4_bin = '((?:[^']|'')*)' THEN '((?:[^']|'')*)'`,
    'g',
  )
  for (const match of sql.matchAll(pattern)) {
    if (unescapeSql(match[1]!) === label) return unescapeSql(match[2]!)
  }
  return null
}

function whereLabels(sql: string, labelColumn: 'item_type' | 'item_subtype'): string[] {
  const match = sql.match(
    new RegExp(
      `TRIM\\(\\\`${labelColumn}\\\`\\) COLLATE utf8mb4_bin IN \\(([^)]*)\\)`,
    ),
  )
  expect(match).not.toBeNull()
  return [...match![1]!.matchAll(/'((?:[^']|'')*)'/g)].map((part) => unescapeSql(part[1]!))
}

function unescapeSql(value: string): string {
  return value.replace(/''/g, "'").replace(/\\\\/g, '\\')
}

describe('line item product code fill', () => {
  it('every type label in the CASE equals the projector, and an unmapped label stays null', () => {
    const sql = lineItemTypeCodeFillSql()
    for (const entry of SUNO_PRODUCT_TYPES) {
      expect(caseResult(sql, 'item_type', entry.label)).toBe(
        sunoProductTypeLabelToCode(entry.label),
      )
    }
    expect(caseResult(sql, 'item_type', 'Widget')).toBeNull()
    expect(caseResult(sql, 'item_type', 'hearing aid')).toBeNull()
    expect(sunoProductTypeLabelToCode('hearing aid')).toBeNull()
    expect(whereLabels(sql, 'item_type')).toEqual(SUNO_PRODUCT_TYPES.map((entry) => entry.label))
    expect(sql).toContain('WHERE `type_code` IS NULL')
    expect(sql).not.toContain('updated_at')
    expect(sql).not.toContain('`item_type` IS NOT NULL')
  })

  it('every subtype label in the CASE equals the projector, and an unmapped label stays null', () => {
    const sql = lineItemSubtypeCodeFillSql()
    for (const entry of SUNO_PRODUCT_SUBTYPES) {
      expect(caseResult(sql, 'item_subtype', entry.label)).toBe(
        sunoProductSubtypeLabelToCode(entry.label),
      )
    }
    expect(caseResult(sql, 'item_subtype', 'Widget')).toBeNull()
    expect(whereLabels(sql, 'item_subtype')).toEqual(
      SUNO_PRODUCT_SUBTYPES.map((entry) => entry.label),
    )
    expect(sql).toContain('WHERE `subtype_code` IS NULL')
    expect(sql).not.toContain('updated_at')
    expect(sql).not.toContain('`item_subtype` IS NOT NULL')
  })
})