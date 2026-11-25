import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { requireClassB } from '../badValues/classB.js'
import { logInfo } from '../log.js'
import type { MapEntry } from '../map/mapSchema.js'
import { SCHEMA_NAME } from '../ident.js'
import { isSafeTable } from '../schema-coverage/tableClass.js'
import {
  CLOUD_DOCUMENT_PATHS,
  IMAGE_COMMIT_PATH,
  IMAGE_MIGRATIONS_PATH,
  IMAGE_SAFE_COLUMNS_PATH,
} from './targets.js'

const IDENTIFIER = SCHEMA_NAME
const HEAD = /^\d{13}$/
const COMMIT = /^[0-9a-f]{40}$/

/** A baked image commit is 40 hex characters. Anything else is absent. */
export function imageCommitText(text: string): string | null {
  const trimmed = text.trim()
  return COMMIT.test(trimmed) ? trimmed : null
}

export interface MigrationDocument {
  head: string
  names: string[]
}

export interface SafeColumnDocument {
  tables: Record<string, string[]>
}

export interface ImageDocuments {
  migrations: MigrationDocument
  columns: SafeColumnDocument
  /** Present for the cloud image. Local transform does not require it. */
  commit: string | null
}

export interface MigrationRow {
  name: string
  timestamp: string
}

export interface LiveColumn {
  table: string
  column: string
}

/** Environment names that must not retarget the baked documents. */
export const DOCUMENT_ENV_NAMES = [
  'SANITIZE_IMAGE_MIGRATIONS',
  'SANITIZE_IMAGE_SAFE_COLUMNS',
  'SANITIZE_IMAGE_COMMIT',
] as const

export function assertNoDocumentOverride(env: NodeJS.ProcessEnv): void {
  for (const name of DOCUMENT_ENV_NAMES) {
    if (env[name] !== undefined && env[name] !== '') throw new Error('pin_unresolved')
  }
}

/** Package root, the parent of the compiled module directory. Same root as the classification map. */
export function sanitizePackageRoot(): string {
  return join(dirname(fileURLToPath(import.meta.url)), '../..')
}

export function localDocumentPaths(packageRoot: string): {
  migrations: string
  columns: string
} {
  return {
    migrations: join(packageRoot, 'image-migrations.json'),
    columns: join(packageRoot, 'image-safe-columns.json'),
  }
}

export function cloudDocumentPaths(): {
  migrations: string
  columns: string
  commit: string
} {
  return {
    migrations: IMAGE_MIGRATIONS_PATH,
    columns: IMAGE_SAFE_COLUMNS_PATH,
    commit: IMAGE_COMMIT_PATH,
  }
}

export function assertCloudPaths(paths: readonly string[]): void {
  for (const path of paths) {
    if (!CLOUD_DOCUMENT_PATHS.includes(path as (typeof CLOUD_DOCUMENT_PATHS)[number])) {
      throw new Error('pin_unresolved')
    }
  }
}

function parseMigrations(text: string): MigrationDocument {
  const parsed = JSON.parse(text) as { head?: unknown; names?: unknown }
  if (typeof parsed.head !== 'string' || !HEAD.test(parsed.head)) throw new Error('schema_mismatch')
  if (!Array.isArray(parsed.names) || parsed.names.some((name) => typeof name !== 'string')) {
    throw new Error('schema_mismatch')
  }
  return { head: parsed.head, names: parsed.names as string[] }
}

function parseColumns(text: string): SafeColumnDocument {
  const parsed = JSON.parse(text) as { tables?: unknown }
  if (parsed.tables === null || typeof parsed.tables !== 'object' || Array.isArray(parsed.tables)) {
    throw new Error('schema_mismatch')
  }
  const tables: Record<string, string[]> = {}
  for (const [table, columns] of Object.entries(parsed.tables as Record<string, unknown>)) {
    if (!Array.isArray(columns) || columns.some((column) => typeof column !== 'string')) {
      throw new Error('schema_mismatch')
    }
    tables[table] = columns as string[]
  }
  return { tables }
}

export function loadLocalDocuments(
  packageRoot: string,
  read: (path: string) => string = readFileSyncUtf8,
): ImageDocuments {
  const paths = localDocumentPaths(packageRoot)
  return {
    migrations: parseMigrations(read(paths.migrations)),
    columns: parseColumns(read(paths.columns)),
    commit: null,
  }
}

/** Cloud loader. Opens only the three fixed paths. */
export function loadCloudDocuments(
  read: (path: string) => string = readFileSyncUtf8,
): ImageDocuments {
  const paths = cloudDocumentPaths()
  assertCloudPaths([paths.migrations, paths.columns, paths.commit])
  return {
    migrations: parseMigrations(read(paths.migrations)),
    columns: parseColumns(read(paths.columns)),
    commit: imageCommitText(read(paths.commit)),
  }
}

function readFileSyncUtf8(path: string): string {
  return readFileSync(path, 'utf8')
}

export function assertSchemaMatch(live: readonly MigrationRow[], baked: MigrationDocument): void {
  if (!HEAD.test(baked.head) || live.length === 0) {
    schemaStop('schema_mismatch', 'unreadable', 'mismatch', 'unread')
  }
  const liveNames = new Set<string>()
  let max = ''
  for (const row of live) {
    if (row.name === '' || row.timestamp === '') {
      schemaStop('schema_mismatch', headWord(row.timestamp), 'mismatch', 'unread')
    }
    liveNames.add(row.name)
    if (row.timestamp > max) max = row.timestamp
  }
  const namesMatch =
    liveNames.size === baked.names.length && baked.names.every((name) => liveNames.has(name))
  if (headWord(max) !== baked.head || !namesMatch) {
    schemaStop('schema_mismatch', headWord(max), 'mismatch', 'unread')
  }
}

export function assertSafeColumns(
  live: readonly LiveColumn[],
  baked: SafeColumnDocument,
  entries: readonly MapEntry[],
): void {
  for (const column of live) {
    if (!isSafeTable(entries, column.table)) continue
    const known = baked.tables[column.table] ?? []
    if (!known.includes(column.column)) {
      if (IDENTIFIER.test(column.table) && IDENTIFIER.test(column.column)) {
        logInfo('safe column unknown', { table: column.table, column: column.column })
      }
      schemaStop('safe_column_unknown', 'unread', 'unread', 'mismatch')
    }
  }
}

export class SchemaStop extends Error {
  readonly migrationHead: string
  readonly migrationNames: string
  readonly safeColumns: string

  constructor(
    reason: 'schema_mismatch' | 'safe_column_unknown',
    words: { migrationHead: string; migrationNames: string; safeColumns: string },
  ) {
    super(reason)
    if (reason === 'schema_mismatch') requireClassB('schema_mismatch')
    else requireClassB('safe_column_unknown')
    this.migrationHead = words.migrationHead
    this.migrationNames = words.migrationNames
    this.safeColumns = words.safeColumns
  }
}

function headWord(value: string): string {
  if (value === '') return 'unreadable'
  return HEAD.test(value) ? value : 'malformed'
}

function schemaStop(
  reason: 'schema_mismatch' | 'safe_column_unknown',
  migrationHead: string,
  migrationNames: string,
  safeColumns: string,
): never {
  if (reason === 'schema_mismatch') requireClassB('schema_mismatch')
  else requireClassB('safe_column_unknown')
  throw new SchemaStop(reason, { migrationHead, migrationNames, safeColumns })
}
