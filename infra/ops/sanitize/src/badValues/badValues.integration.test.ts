import '../testSetup/localOnly.js'
import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import type { LiveSchema } from '../schema-coverage/liveSchema.js'
import { scanBadValues } from './scan.js'
import { assertClassB } from './classB.js'

const schema: LiveSchema = { columns: [], indexes: [], foreignKeys: [], triggers: [] }
const entry: MapEntry = {
  table: 'patient',
  column: 'date_of_birth',
  action: 'generalize',
  generalize: 'dob_month_cap90',
  semantic_role: 'operational_metadata',
  identifies: 'none',
  notes: 'fixture',
}

describe('bad values on a clone (AC 1, AC 4)', () => {
  it('blanks an unreadable date of birth and records the reason without the value', async () => {
    const scanned = await scanBadValues({
      conn: {
        query: async (sql) => {
          if (sql.includes('COUNT')) return [{ n: 1 }]
          if (sql.includes('date_of_birth')) return [{ id: '9', value: '0000-00-00' }]
          return []
        },
      },
      schema,
      entries: [entry],
      pepper: 'integration-pepper',
    })
    const column = scanned.columns.find((row) => row.reason_code === 'dob_unreadable')
    expect(column?.rows_affected).toBeGreaterThan(0)
    expect(JSON.stringify(scanned)).not.toContain('0000-00-00')
    expect(scanned.hashes[0]?.hash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('stops on a class B id path and does not return a value', () => {
    expect(() =>
      assertClassB('json_id_path', { table: 'note', column: 'body', value: 'unmapped-id' }),
    ).toThrow(/note\.body count=1/)
  })
})
