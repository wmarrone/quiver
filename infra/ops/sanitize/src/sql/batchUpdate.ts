import { quoteIdent } from '../schema-coverage/liveSchema.js'

/** One CASE statement covers this many ids. MySQL's placeholder limit stays far above it. */
export const WRITE_PAGE = 500

export async function updateColumnPage(
  query: (sql: string, params: readonly unknown[]) => Promise<void>,
  table: string,
  column: string,
  idColumn: string,
  rows: readonly { id: string; value: unknown }[],
): Promise<number> {
  let statements = 0
  for (let offset = 0; offset < rows.length; offset += WRITE_PAGE) {
    const page = rows.slice(offset, offset + WRITE_PAGE)
    const when = page.map(() => 'WHEN ? THEN ?').join(' ')
    const params: unknown[] = []
    for (const row of page) params.push(row.id, row.value)
    for (const row of page) params.push(row.id)
    const ids = page.map(() => '?').join(', ')
    const id = quoteIdent(idColumn)
    await query(
      `UPDATE ${quoteIdent(table)} SET ${quoteIdent(column)} = CASE ${id} ${when} END WHERE ${id} IN (${ids})`,
      params,
    )
    statements += 1
  }
  return statements
}
