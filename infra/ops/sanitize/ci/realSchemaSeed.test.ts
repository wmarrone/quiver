import type { Connection } from 'mysql2/promise'
import { describe, expect, it } from 'vitest'
import { resetAndSeed } from './realSchemaSeed.js'

describe('resetAndSeed', () => {
  it('clears helper tables, keeps the catalog, and inserts the synthetic rows', async () => {
    const statements: string[] = []
    let schema = 0
    const conn = {
      query: async (sql: string) => {
        statements.push(sql)
        if (!sql.includes('information_schema')) return [[]]
        schema += 1
        if (schema === 1) return [[{ name: '_sanitize_idmap' }]]
        return [[{ name: 'cdr_patient' }, { TABLE_NAME: 'typeorm_migrations' }, { name: 'org' }]]
      },
    }
    await resetAndSeed(conn as unknown as Connection)
    expect(statements.some((sql) => sql.startsWith('DROP TABLE'))).toBe(true)
    expect(statements.some((sql) => sql.includes('TRUNCATE TABLE `cdr_patient`'))).toBe(true)
    expect(statements.some((sql) => sql.includes('TRUNCATE TABLE `typeorm_migrations`'))).toBe(
      false,
    )
    expect(statements.some((sql) => sql.startsWith('INSERT INTO `cdr_patient`'))).toBe(true)
    expect(statements.some((sql) => sql.startsWith('INSERT INTO `consent_decision`'))).toBe(true)
    expect(statements.at(-1)).toBe('SET FOREIGN_KEY_CHECKS = 1')
  })
})
