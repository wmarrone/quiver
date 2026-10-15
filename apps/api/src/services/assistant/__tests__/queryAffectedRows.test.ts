import { describe, expect, it } from 'vitest'
import { queryAffectedRows } from '../typeormAssistantStore'

describe('queryAffectedRows', () => {
  it('reads a header object, a header array, and everything else as zero', () => {
    expect(queryAffectedRows({ affectedRows: 2 })).toBe(2)
    expect(queryAffectedRows({ affectedRows: 0 })).toBe(0)
    expect(queryAffectedRows([{ affectedRows: 1 }])).toBe(1)
    expect(queryAffectedRows([])).toBe(0)
    expect(queryAffectedRows(null)).toBe(0)
    expect(queryAffectedRows('nope')).toBe(0)
    expect(queryAffectedRows({ ok: true })).toBe(0)
  })
})
