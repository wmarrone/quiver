import { describe, expect, it } from 'vitest'
import { asRow, asRows, cellText, smokeConn } from './sqlConn.js'
import { assertIdent, quoteIdent } from './ident.js'

describe('sql helpers', () => {
  it('unwraps tuples, cells, and local smoke connections', async () => {
    expect(asRows([[{ id: 1 }], []])).toEqual([{ id: 1 }])
    expect(asRows([{ id: 2 }])).toEqual([{ id: 2 }])
    expect(asRows('nope')).toEqual([])
    expect(asRow(null)).toEqual({})
    expect(asRow([{ id: 1 }])).toEqual({})
    expect(asRow({ id: 3 }).id).toBe(3)
    expect(cellText(null)).toBeNull()
    expect(cellText(undefined)).toBeNull()
    expect(cellText(new Date('2026-03-15T00:00:00Z'))).toBe('2026-03-15')
    expect(cellText(4n)).toBe('4')
    expect(cellText({ a: 1 })).toBe('{"a":1}')
    expect(cellText('OH')).toBe('OH')
    const viewed = smokeConn({
      host: 'clone.example',
      query: async () => [[{ id: 1 }], []],
      streamQuery: async function* streamQuery() {},
    })
    await expect(viewed.query('SELECT 1')).resolves.toEqual([{ id: 1 }])
    expect(quoteIdent('patient')).toBe('`patient`')
    expect(() => assertIdent('bad name')).toThrow(/unsafe/)
  })
})
