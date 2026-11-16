/**
 * Creates the scratch databases and seeds the full one. The image workflow
 * calls this before it assumes the build role. It prints neither the pepper
 * nor row contents.
 */

import mysql from 'mysql2/promise'
import { resetAndSeed } from './realSchemaSeed.js'

function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`missing_${name}`)
  return value
}

function databaseName(value: string): string {
  if (!/^[a-z][a-z0-9_]*$/.test(value)) throw new Error('database_name')
  return value
}

async function main(): Promise<void> {
  const host = required('DB_HOST')
  const user = required('DB_USER')
  const password = required('DB_PASSWORD')
  const port = Number(process.env.DB_PORT ?? '3306')
  const database = databaseName(required('DB_NAME'))
  const extra = process.env.SANITIZE_SHORT_DATABASE
  const names = [database, ...(extra ? [databaseName(extra)] : [])]
  const admin = await mysql.createConnection({ host, port, user, password })
  for (const name of names) {
    await admin.query(`CREATE DATABASE IF NOT EXISTS \`${name}\``)
  }
  await admin.end()
  if (process.env.SANITIZE_SEED_ACTION === 'create') return
  const conn = await mysql.createConnection({ host, port, user, password, database })
  await resetAndSeed(conn)
  await conn.end()
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'seed_failed'
  process.stderr.write(`${message}\n`)
  process.exit(1)
})
