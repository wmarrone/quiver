import type { SqlConn } from '../schema-coverage/liveSchema.js'

/** Test helpers for the paged writers. Fixtures answer a COUNT, a page and a batched CASE write. */

export function isTransactionStatement(sql: string): boolean {
  return /^(START TRANSACTION|COMMIT|ROLLBACK)/i.test(sql.trim())
}

export function isCount(sql: string): boolean {
  return sql.includes('SELECT COUNT(*) AS n FROM')
}

/** Decodes `UPDATE t SET c = CASE id WHEN ? THEN ? ... END WHERE id IN (...)` into its writes. */
export function caseWrites(
  sql: string,
  params: readonly unknown[] | undefined,
): { id: string; value: unknown }[] | undefined {
  if (!/^UPDATE .* = CASE `[^`]+` WHEN /s.test(sql.trim()) || params === undefined) return undefined
  const count = params.length / 3
  const writes: { id: string; value: unknown }[] = []
  for (let index = 0; index < count; index += 1) {
    writes.push({ id: String(params[index * 2]), value: params[index * 2 + 1] })
  }
  return writes
}

const LABEL = /\/\* \w+ (\w+)\.(\w*) \*\/\s*$/

/**
 * Wraps a page mock for a paged writer. A transaction statement is accepted. The COUNT a page
 * loop asks first is answered by asking the mock for the first page of the same table and column,
 * so the count always equals what the mock then returns. `extra` adds select terms per column,
 * for a mock that keys on a companion column.
 */
export function countedConn(
  inner: SqlConn,
  options: { alias?: string; extra?: Readonly<Record<string, string>> } = {},
): SqlConn {
  const alias = options.alias ?? 'value'
  return {
    async query(sql: string, params?: unknown[]): Promise<[unknown, unknown]> {
      if (isTransactionStatement(sql)) return [[], []]
      if (!isCount(sql)) return inner.query(sql, params)
      const label = LABEL.exec(sql)
      const table = label?.[1] ?? /FROM `([^`]+)`/.exec(sql)?.[1] ?? ''
      const column = label?.[2] ?? ''
      const extra = options.extra?.[column] ?? ''
      const select =
        column === '' ? '`id` AS id' : `\`id\` AS id, \`${column}\` AS ${alias}${extra}`
      const [page] = await inner.query(
        `SELECT ${select} FROM \`${table}\` WHERE \`id\` > ? ORDER BY \`id\` LIMIT 5000`,
        ['0'],
      )
      return [[{ n: Array.isArray(page) ? page.length : 0 }], []]
    },
  }
}
