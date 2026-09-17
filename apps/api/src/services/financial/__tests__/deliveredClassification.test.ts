import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FINANCIAL_DEVICE_TYPE_CODES } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import {
  DELIVERED_SQL,
  FINANCIAL_DELIVERED_DEVICE_CODES,
  assertDeliveredSqlOmitsCloseOutColumns,
  financialDeliveredCandidateSql,
  financialDeliveredInstantSql,
  financialDeliveredUnverifiedCaseSql,
} from '../deliveredClassification'

const identityWindows = {
  deviceWindow: { sql: '(1=1)' },
  serviceWindow: { sql: '(1=1)' },
  unverifiedWindow: { sql: '(1=1)' },
}

function candidateSql(): string {
  return financialDeliveredCandidateSql(identityWindows)
}

describe('delivered SQL (production month-to-date query)', () => {
  it('getMonthToDate sums these fragments, not a JS classifier', () => {
    const src = readFileSync(join(__dirname, '../financialMonthToDateService.ts'), 'utf8')
    expect(src).toContain('financialDeliveredCandidateSql')
    expect(src).toContain('financialDeliveredUnverifiedCaseSql')
    expect(src).toContain('FINANCIAL_DELIVERED_DEVICE_CODES')
    expect(src).toContain('line.deliveredAt')
    expect(src).toContain('visit.scheduledAt')
    expect(src).toContain('invoice.issuedAt')
    expect(src).not.toContain('classifyDeliveredLine')
    expect(src).not.toContain('sumDeliveredInLocationWindows')
  })

  it('assembles the three branch predicates and never close-out columns', () => {
    const sql = candidateSql()
    expect(sql).toContain(DELIVERED_SQL.device)
    expect(sql).toContain(DELIVERED_SQL.service)
    expect(sql).toContain(DELIVERED_SQL.unverified)
    expect(() => assertDeliveredSqlOmitsCloseOutColumns(sql)).not.toThrow()
    expect(sql.toLowerCase()).not.toMatch(/ended/)
    expect(sql.toLowerCase()).not.toMatch(/visit_anchor/)
  })

  it('HAID and COIM are in the device IN-list the query binds', () => {
    expect(FINANCIAL_DELIVERED_DEVICE_CODES).toEqual([...FINANCIAL_DEVICE_TYPE_CODES])
    expect(FINANCIAL_DEVICE_TYPE_CODES).toContain('HAID')
    expect(FINANCIAL_DEVICE_TYPE_CODES).toContain('COIM')
    expect(DELIVERED_SQL.device).toContain('line.typeCode IN (:...deviceCodes)')
    expect(candidateSql()).toContain(DELIVERED_SQL.device)
  })

  it('device branch requires delivered_at so a null stamp is not delivered', () => {
    expect(DELIVERED_SQL.device).toContain('line.deliveredAt IS NOT NULL')
  })

  it('FEE and SVC are not device codes; they take the non-device SQL', () => {
    expect(FINANCIAL_DEVICE_TYPE_CODES as readonly string[]).not.toContain('FEE')
    expect(FINANCIAL_DEVICE_TYPE_CODES as readonly string[]).not.toContain('SVC')
    expect(DELIVERED_SQL.service).toContain('line.typeCode NOT IN (:...deviceCodes)')
    expect(DELIVERED_SQL.unverified).toContain('line.typeCode NOT IN (:...deviceCodes)')
  })

  it('completed visit service books on scheduled_at, not ended_at', () => {
    expect(DELIVERED_SQL.service).toContain("visit.status = 'completed'")
    expect(DELIVERED_SQL.service).toContain('visit.scheduledAt IS NOT NULL')
    expect(DELIVERED_SQL.service.toLowerCase()).not.toMatch(/ended/)
    expect(DELIVERED_SQL.service.toLowerCase()).not.toMatch(/visit_anchor/)
  })

  it('arrived / ready visits are not the completion predicate', () => {
    expect(DELIVERED_SQL.service).not.toContain('arrived')
    expect(DELIVERED_SQL.service).not.toContain('ready')
  })

  it('unverified is non-device, no visit, issued_at present; civil window is the cap', () => {
    expect(DELIVERED_SQL.unverified).toContain('invoice.visitId IS NULL')
    expect(DELIVERED_SQL.unverified).toContain('invoice.issuedAt IS NOT NULL')
    expect(DELIVERED_SQL.unverified).not.toContain('issuedAt <= :asOf')
    const unverifiedCase = financialDeliveredUnverifiedCaseSql({ sql: '(1=1)' })
    expect(unverifiedCase).toContain(DELIVERED_SQL.unverified)
    expect(unverifiedCase.toLowerCase()).not.toMatch(/ended/)
  })

  it('instant CASE and unverified predicate stay in lockstep without issued_at <= asOf', () => {
    expect(financialDeliveredInstantSql()).not.toContain('issued_at <= :asOf')
    expect(DELIVERED_SQL.unverified).not.toContain('issuedAt <= :asOf')
  })

  it('delivered day uses the classification instant, not always issued_at', () => {
    const sql = financialDeliveredInstantSql()
    expect(sql).toContain('line.delivered_at')
    expect(sql).toContain('visit.scheduled_at')
    expect(sql).toContain('invoice.issued_at')
    expect(sql).not.toContain('deliveredAt')
    expect(sql).not.toContain('scheduledAt')
    expect(sql).not.toContain('issuedAt')
    expect(sql.toLowerCase()).not.toMatch(/ended/)
  })
})
