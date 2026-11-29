import type { Connection } from 'mysql2/promise'
import { describe, expect, it } from 'vitest'
import { goldenSeed } from './goldenSeed.js'

describe('goldenSeed', () => {
  it('seeds the shared rows and the extra edge rows', async () => {
    const statements: string[] = []
    let schema = 0
    const conn = {
      query: async (sql: string) => {
        statements.push(sql)
        if (!sql.includes('information_schema')) return [[]]
        schema += 1
        if (schema === 1) return [[]]
        return [[{ name: 'org' }, { name: 'typeorm_migrations' }]]
      },
    }
    await goldenSeed(conn as unknown as Connection)
    expect(statements.some((sql) => sql.startsWith('INSERT INTO `cdr_patient`'))).toBe(true)
    expect(statements.filter((sql) => sql.startsWith('INSERT INTO `org`'))).toHaveLength(2)
    expect(
      statements.some((sql) => sql.startsWith('UPDATE `cdr_patient` SET `date_of_birth`')),
    ).toBe(true)
    expect(statements).toContain('SET FOREIGN_KEY_CHECKS = 1')
    // A fixed session clock makes every timestamp default repeatable. It is released at the end.
    expect(statements.some((sql) => sql.startsWith('SET TIMESTAMP = ') && /\d/.test(sql))).toBe(
      true,
    )
    expect(statements).toContain("SET time_zone = '+00:00'")
    expect(statements.at(-1)).toBe('SET TIMESTAMP = DEFAULT')
  })
})
