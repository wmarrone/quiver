/**
 * The contract migration must run to completion against a database that still
 * has Secrets Manager pointers and no ciphertext — that is the expected state,
 * because the values are re-entered by an operator rather than backfilled.
 *
 * An earlier revision threw in that case to protect a backfill that no longer
 * exists, so these tests fail against it.
 */
import type { QueryRunner } from 'typeorm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DropOrgScopedSecretArns1745645100074 } from '../../migrations/1745645100074-DropOrgScopedSecretArns'

type Reply = (sql: string) => unknown

/** Records every statement and answers SELECTs from `reply`. */
function fakeQueryRunner(reply: Reply): { runner: QueryRunner; statements: string[] } {
  const statements: string[] = []
  const runner = {
    query: (sql: string) => {
      statements.push(sql)
      return Promise.resolve(reply(sql))
    },
  } as unknown as QueryRunner
  return { runner, statements }
}

/** One pointer row of each kind, none of them carrying ciphertext. */
const pointersButNoCiphertext: Reply = (sql) => {
  if (/SELECT\s+`slug`\s+FROM\s+`org_ehr_connection`/i.test(sql)) {
    return [{ slug: 'conn-abc' }]
  }
  if (/COUNT\(\*\)/i.test(sql)) {
    return [{ n: 1 }]
  }
  return []
}

const indexOfMatch = (statements: string[], re: RegExp): number =>
  statements.findIndex((s) => re.test(s))

describe('DropOrgScopedSecretArns1745645100074', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('completes when rows still point at Secrets Manager with no ciphertext', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const { runner, statements } = fakeQueryRunner(pointersButNoCiphertext)

    await expect(new DropOrgScopedSecretArns1745645100074().up(runner)).resolves.toBeUndefined()

    expect(indexOfMatch(statements, /DROP COLUMN `password_secret_arn`/)).toBeGreaterThan(-1)
    expect(indexOfMatch(statements, /DROP COLUMN `bearer_token_secret_arn`/)).toBeGreaterThan(-1)
    expect(indexOfMatch(statements, /JSON_REMOVE/)).toBeGreaterThan(-1)
  })

  it('deletes ciphertext-less connections before making the column NOT NULL', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const { runner, statements } = fakeQueryRunner(pointersButNoCiphertext)

    await new DropOrgScopedSecretArns1745645100074().up(runner)

    const deleteAt = indexOfMatch(statements, /DELETE FROM `org_ehr_connection`/)
    const notNullAt = indexOfMatch(statements, /`bearer_token_ciphertext` text NOT NULL/)
    expect(deleteAt).toBeGreaterThan(-1)
    expect(notNullAt).toBeGreaterThan(-1)
    expect(deleteAt).toBeLessThan(notNullAt)
  })

  it('names what it abandons so the migrate log is the re-entry record', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const { runner } = fakeQueryRunner(pointersButNoCiphertext)

    await new DropOrgScopedSecretArns1745645100074().up(runner)

    const lines = log.mock.calls.map((c) => String(c[0]))
    expect(lines.some((l) => l.includes('external_credential=1') && l.includes('auth_domain=1'))).toBe(
      true,
    )
    expect(lines.some((l) => l.includes('conn-abc'))).toBe(true)
  })

  it('issues no DELETE when every connection already has a ciphertext', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const { runner, statements } = fakeQueryRunner((sql) =>
      /COUNT\(\*\)/i.test(sql) ? [{ n: 0 }] : [],
    )

    await new DropOrgScopedSecretArns1745645100074().up(runner)

    expect(indexOfMatch(statements, /DELETE FROM `org_ehr_connection`/)).toBe(-1)
    expect(log.mock.calls.map((c) => String(c[0])).some((l) => l.includes('deleting'))).toBe(false)
  })
})
