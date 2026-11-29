import { jsonColumnText } from '../schema-coverage/jsonPathWalk.js'
import { idText, quoteIdent, type SqlConn } from '../schema-coverage/liveSchema.js'
import { dateText } from '../badValues/classify.js'
import type { RunProgress } from '../measure/progress.js'
import { updateColumnPage } from '../sql/batchUpdate.js'
import { forEachPage } from '../sql/paging.js'

export interface PageRow {
  id: string
  value: unknown
  extra: unknown
  scopeValues: unknown[]
}

export interface PageCtx {
  pageSize: number
  progress?: RunProgress
}

/** Keyset pages by id. One transaction per page unless the pass only reads. Fails if a row is skipped. */
export async function eachPage(
  conn: SqlConn,
  spec: {
    table: string
    column: string
    extra?: string
    companions?: readonly string[]
    jsonText?: boolean
    write?: boolean
    /** Restricts the pages to rows this SQL predicate selects. */
    where?: string
  },
  ctx: PageCtx,
  handler: (page: PageRow[]) => Promise<void>,
): Promise<void> {
  const extraSql = spec.extra === undefined ? '' : `, ${quoteIdent(spec.extra)} AS extra`
  const companions = spec.companions ?? []
  const scopeSql = companions.map((name) => `, ${quoteIdent(name)} AS ${quoteIdent(name)}`).join('')
  const valueSql = spec.jsonText ? jsonColumnText(quoteIdent(spec.column)) : quoteIdent(spec.column)
  await forEachPage(
    conn,
    {
      phase: 'column_writes',
      table: spec.table,
      column: spec.column,
      select: `\`id\` AS id, ${valueSql} AS value${extraSql}${scopeSql}`,
      pageSize: ctx.pageSize,
      where: spec.where,
      write: spec.write,
      progress: ctx.progress,
    },
    async (rows) => {
      await handler(
        rows.map((row) => ({
          id: idText(row.id),
          value: row.value,
          extra: row.extra,
          scopeValues: companions.map((name) => row[name]),
        })),
      )
    },
  )
}

export function sameText(current: unknown, next: unknown): boolean {
  const left = textOrNull(current)
  if (next == null) return left == null
  return left === String(next)
}

export async function writeChanged(
  conn: SqlConn,
  table: string,
  column: string,
  rows: readonly { id: string; value: unknown }[],
): Promise<void> {
  await updateColumnPage(
    async (sql, params) => {
      await conn.query(sql, [...params])
    },
    table,
    column,
    'id',
    rows,
  )
}

export function textOrNull(value: unknown): string | null {
  if (value == null) return null
  if (value instanceof Date) return dateText(value)
  return String(value)
}
