import { readFileSync } from 'node:fs'
import mysql from 'mysql2/promise'
import type { SqlRow } from './schema-coverage/liveSchema.js'
import type { PipelineConn } from './sanitizeConnection.js'

/** Same gate as the API: TLS only when DB_SSL_CA_PATH is set. The image sets it. */
export function mysqlTlsOptions(): { ca: string; rejectUnauthorized: true } | undefined {
  const path = process.env.DB_SSL_CA_PATH
  if (path == null || path.length === 0) return undefined
  return { ca: readFileSync(path, 'utf8'), rejectUnauthorized: true }
}

export type ClosableConn = PipelineConn & { close(): Promise<void> }

export async function connectMysql(target: {
  host: string
  port?: number
  user: string
  password: string
  database: string
}): Promise<ClosableConn> {
  const conn = await mysql.createConnection({
    host: target.host,
    ...(target.port === undefined ? {} : { port: target.port }),
    user: target.user,
    password: target.password,
    database: target.database,
    timezone: 'Z',
    dateStrings: ['DATE'],
    ssl: mysqlTlsOptions(),
  })
  return {
    host: target.host,
    close: () => conn.end(),
    query: (sql, params) => conn.query(sql, params as never) as Promise<[unknown[], unknown]>,
    streamQuery(sql: string): AsyncIterable<SqlRow> {
      const inner = conn as unknown as {
        connection: { query(statement: string): { stream(): AsyncIterable<SqlRow> } }
      }
      return inner.connection.query(sql).stream()
    },
  }
}
