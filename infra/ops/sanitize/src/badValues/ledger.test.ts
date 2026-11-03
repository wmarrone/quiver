import { describe, expect, it } from 'vitest'
import { noteQuarantine, runWithLedger } from './currentLedger.js'
import { edgeCaseReport, QuarantineLedger } from './ledger.js'

describe('quarantine ledger', () => {
  it('caps hashes at 100 and omits them from the report file', () => {
    const ledger = new QuarantineLedger()
    ledger.observe('patient', 'date_of_birth', 'dob_unreadable', 10)
    for (let id = 0; id < 120; id += 1) {
      ledger.note({
        table: 'patient',
        column: 'date_of_birth',
        reason: 'dob_unreadable',
        action: 'blanked_to_null',
        where: 'preflight',
        originalId: String(id),
        pepper: 'pepper-fixture-value',
        nonNull: 200,
      })
    }
    ledger.note({
      table: 'patient',
      column: 'date_of_birth',
      reason: 'dob_unreadable',
      action: 'blanked_to_null',
      where: 'write',
    })
    const columns = ledger.columns()
    const preflight = columns.find((column) => column.where_found === 'preflight')
    expect(preflight?.rows_affected).toBe(120)
    expect(preflight?.high_share).toBe(true)
    expect(preflight?.description).not.toContain('1936')
    expect(ledger.hashes()).toHaveLength(100)
    const report = JSON.stringify(edgeCaseReport(columns))
    expect(report).not.toContain('hash')
    expect(report).not.toContain('pepper')
    ledger.observe('patient', 'date_of_birth', 'dob_unreadable', 1)
    expect(ledger.columns().filter((column) => column.where_found === 'preflight')).toHaveLength(1)
    ledger.note({
      table: 'patient',
      column: 'date_of_birth',
      reason: 'dob_unreadable',
      action: 'blanked_to_null',
      where: 'preflight',
      originalId: '1',
      pepper: 'pepper-fixture-value',
    })
    expect(
      ledger.columns().find((column) => column.where_found === 'preflight')?.rows_affected,
    ).toBe(120)
    expect(ledger.hashes()).toHaveLength(100)
  })

  it('lists a checked column that had nothing to blank', () => {
    const ledger = new QuarantineLedger()
    ledger.observe('visit', 'starts_at', 'datetime_unreadable', 4)
    ledger.setNonNull('visit', 'starts_at', 4)
    const [column] = ledger.columns()
    expect(column?.rows_affected).toBe(0)
    expect(column?.share).toBe(0)
    expect(column?.high_share).toBe(false)
  })

  it('counts a value first seen at write time on the scan ledger', async () => {
    const ledger = new QuarantineLedger()
    const note = {
      table: 'visit',
      column: 'starts_at',
      reason: 'datetime_unreadable' as const,
      action: 'blanked_to_null' as const,
      where: 'write' as const,
      originalId: '4',
    }
    noteQuarantine(note)
    expect(ledger.columns()).toEqual([])
    await runWithLedger(ledger, 'pepper-fixture-value', async () => {
      noteQuarantine(note)
      noteQuarantine(note)
    })
    expect(ledger.columns()[0]?.rows_affected).toBe(1)
    expect(ledger.hashes()).toHaveLength(1)
  })

  it('counts a value seen at preflight and write once', () => {
    const ledger = new QuarantineLedger()
    const note = {
      table: 'visit',
      column: 'starts_at',
      reason: 'datetime_unreadable' as const,
      action: 'blanked_to_null' as const,
      originalId: '4',
      pepper: 'pepper-fixture-value',
    }
    ledger.note({ ...note, where: 'preflight' })
    ledger.note({ ...note, where: 'write' })
    expect(ledger.columns().reduce((sum, column) => sum + column.rows_affected, 0)).toBe(1)
    expect(ledger.hashes()).toHaveLength(1)
  })
})
