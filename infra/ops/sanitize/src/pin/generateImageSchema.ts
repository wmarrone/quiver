/**
 * Writes the committed migration and safe-column documents from a migrated
 * database. Reads `typeorm_migrations`, not the migration directory.
 *
 *   pnpm --filter @quiver/sanitize generate:image-schema
 *   pnpm --filter @quiver/sanitize generate:image-schema -- --check
 */
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createConnection } from 'mysql2/promise'
import { loadMap } from '../map/loadMap.js'
import { isSafeTable } from '../schema-coverage/tableClass.js'
import {
  loadLocalDocuments,
  localDocumentPaths,
  type MigrationDocument,
  type SafeColumnDocument,
} from './imageSchema.js'

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')
const MAP_PATH = join(PACKAGE_ROOT, 'classification-map.yaml')

async function main(): Promise<void> {
  const check = process.argv.includes('--check')
  const conn = await createConnection({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  })
  try {
    const [migrationRows] = await conn.query('SELECT `name`, `timestamp` FROM `typeorm_migrations`')
    const names: string[] = []
    let head = ''
    for (const row of migrationRows as { name: unknown; timestamp: unknown }[]) {
      const name = String(row.name)
      const timestamp = String(row.timestamp)
      names.push(name)
      if (timestamp > head) head = timestamp
    }
    names.sort()
    const migrations: MigrationDocument = { head, names }

    const loaded = loadMap(MAP_PATH)
    const [tableRows] = await conn.query(
      'SELECT TABLE_NAME AS table_name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()',
    )
    const safeTables = (tableRows as { table_name: string }[])
      .map((row) => row.table_name)
      .filter((table) => isSafeTable(loaded.map.entries, table))
      .sort()
    const tables: Record<string, string[]> = {}
    for (const table of safeTables) {
      const [columnRows] = await conn.query(
        'SELECT COLUMN_NAME AS column_name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY COLUMN_NAME',
        [table],
      )
      tables[table] = (columnRows as { column_name: string }[]).map((row) => row.column_name)
    }
    const columns: SafeColumnDocument = { tables }
    const paths = localDocumentPaths(PACKAGE_ROOT)
    if (check) {
      const baked = loadLocalDocuments(PACKAGE_ROOT)
      const sameMigrations = JSON.stringify(baked.migrations) === JSON.stringify(migrations)
      const sameColumns = JSON.stringify(baked.columns) === JSON.stringify(columns)
      if (!sameMigrations || !sameColumns) {
        process.stderr.write(
          'image schema drift: run pnpm --filter @quiver/sanitize generate:image-schema and commit the result\n',
        )
        process.exitCode = 1
      }
      return
    }
    writeFileSync(paths.migrations, `${JSON.stringify(migrations, null, 2)}\n`)
    writeFileSync(paths.columns, `${JSON.stringify(columns, null, 2)}\n`)
  } finally {
    await conn.end()
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.name : 'error'
  process.stderr.write(`${message}\n`)
  process.exitCode = 1
})
