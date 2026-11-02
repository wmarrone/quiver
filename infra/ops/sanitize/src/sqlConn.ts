export interface SqlConn {
  query(sql: string, params?: readonly unknown[]): Promise<unknown[]>
  host: string
}

export interface PipelineConn {
  host: string
  query(sql: string, params?: unknown[]): Promise<[unknown, unknown]>
  streamQuery(sql: string): AsyncIterable<Record<string, unknown>>
}

export function smokeConn(conn: PipelineConn): SqlConn {
  return {
    host: conn.host,
    query: async (sql, params) => {
      const [rows] = await conn.query(sql, params === undefined ? undefined : [...params])
      return Array.isArray(rows) ? rows : []
    },
  }
}

export function asRows(result: unknown): unknown[] {
  if (Array.isArray(result) && result.length === 2 && Array.isArray(result[0])) return result[0]
  return Array.isArray(result) ? result : []
}

export function asRow(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) out[key] = child
  return out
}

export function cellText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}
