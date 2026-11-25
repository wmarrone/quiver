import { describe, expect, it } from 'vitest'
import { noteQuarantine, runWithLedger, sealQuarantineOrder } from './currentLedger.js'
import { QuarantineLedger } from './ledger.js'

const base = {
  reason: 'json_value_unreadable' as const,
  action: 'blanked_to_null' as const,
  where: 'write' as const,
  pepper: 'pepper-fixture-value',
}

const note = (ledger: QuarantineLedger, table: string, column: string, id: string): void =>
  ledger.note({ ...base, table, column, originalId: id })

function feed(order: ReadonlyArray<readonly [string, string, string]>): QuarantineLedger {
  const ledger = new QuarantineLedger()
  note(ledger, 'zeta', 'first', '1')
  note(ledger, 'alpha', 'second', '1')
  ledger.seal()
  for (const [table, column, id] of order) note(ledger, table, column, id)
  return ledger
}

describe('quarantine ledger order (QVR-256 slice 7)', () => {
  const first = [
    ['widget', 'doc', '1'],
    ['gadget', 'doc', '1'],
    ['gadget', 'doc', '2'],
  ] as const
  const second = [first[2], first[0], first[1]] as const

  it('reports the same columns and hashes whatever order the workers finished in', () => {
    const left = feed(first)
    const right = feed(second)
    expect(right.columns()).toEqual(left.columns())
    expect(right.hashes()).toEqual(left.hashes())
  })

  it('keeps the serial phases in the order they were noted and sorts what comes after the seal', () => {
    const columns = feed(first).columns()
    expect(columns.map((column) => column.table)).toEqual(['zeta', 'alpha', 'gadget', 'widget'])
  })

  it('does not reorder anything before the seal is called', () => {
    const ledger = new QuarantineLedger()
    note(ledger, 'zeta', 'a', '1')
    note(ledger, 'alpha', 'a', '1')
    expect(ledger.columns().map((column) => column.table)).toEqual(['zeta', 'alpha'])
  })

  it('seals the ledger of the current run, and does nothing outside a run', async () => {
    sealQuarantineOrder()
    const ledger = new QuarantineLedger()
    await runWithLedger(ledger, 'pepper-fixture-value', async () => {
      noteQuarantine({ ...base, table: 'zeta', column: 'a', originalId: '1' })
      sealQuarantineOrder()
      noteQuarantine({ ...base, table: 'widget', column: 'a', originalId: '1' })
      noteQuarantine({ ...base, table: 'gadget', column: 'a', originalId: '1' })
    })
    expect(ledger.columns().map((column) => column.table)).toEqual(['zeta', 'gadget', 'widget'])
  })
})
