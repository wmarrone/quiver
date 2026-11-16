import { join } from 'node:path'
import { PROTECTED_DATABASES } from '../integrationGuard.js'
import { assertIdent } from '../ident.js'
import { assertLocalHost } from '../localHost.js'
import { logInfo } from '../log.js'
import type { ImageDocuments } from '../pin/imageSchema.js'
import type { DumpSpawn } from '../pack/packDump.js'
import {
  sanitizeConnection,
  type PipelineConn,
  type SanitizeResult,
} from '../sanitizeConnection.js'
import { generateRunId } from '../start.js'

export const LOCAL_WARNING = 'local mode is for synthetic data only; never load a prod copy into it'

const MIN_PEPPER_BYTES = 32
const UNKNOWN_SYSTEM_VARIABLE = 1193
const CLOUD_MARKER = /rds|aurora|amazonaws/i

type Env = Readonly<Record<string, string | undefined>>

export interface LocalTarget {
  host: string
  port: number
  user: string
  password: string
  database: string
}

export interface LocalDeps {
  connect: (target: LocalTarget) => Promise<PipelineConn & { close?: () => Promise<void> }>
  mysqldumpVersion: () => Promise<string>
  mapPath: string
  determinationPath: string
  sanitizerCommit: string
  port: () => number
  now?: () => Date
  populations?: Record<string, number>
  spawnDump?: DumpSpawn
  /** Tests pass the fixture documents. Production local reads the package files. */
  documents?: ImageDocuments
}

interface Settings {
  target: LocalTarget
  pepper: string
  outDir: string
  stopAfter?: 'coverage' | 'preflight'
}

function required(env: Env, name: string): string {
  const value = env[name]
  if (value === undefined || value === '') throw new Error(`local mode requires ${name}`)
  return value
}

function localStop(argv: readonly string[]): 'coverage' | 'preflight' | undefined {
  const index = argv.indexOf('--stop-after')
  if (index === -1) return undefined
  const value = argv[index + 1]
  if (value === 'coverage' || value === 'preflight') return value
  throw new Error('--stop-after must be gate, probe, coverage, or preflight')
}

function packOut(argv: readonly string[]): string {
  const index = argv.indexOf('--pack-out')
  if (index === -1) return join(process.cwd(), 'sanitize-local-out')
  const value = argv[index + 1]
  if (value === undefined || value.startsWith('--'))
    throw new Error('--pack-out requires a directory')
  return value
}

/**
 * Every refusal that needs no connection, in the order the card fixes: host, pepper, database.
 * Nothing here opens a socket, and no AWS client exists in this module.
 */
export function localSettings(argv: readonly string[], env: Env, port: () => number): Settings {
  const host = env.SANITIZE_DB_HOST || '127.0.0.1'
  assertLocalHost(host)
  const pepper = required(env, 'SANITIZE_LOCAL_PEPPER')
  if (Buffer.byteLength(pepper) < MIN_PEPPER_BYTES) {
    throw new Error(`SANITIZE_LOCAL_PEPPER must be at least ${MIN_PEPPER_BYTES} bytes`)
  }
  const database = assertIdent(required(env, 'SANITIZE_DATABASE'))
  if (PROTECTED_DATABASES.has(database)) {
    throw new Error('local mode refuses an application database name')
  }
  return {
    target: {
      host,
      port: port(),
      user: env.SANITIZE_DB_USER || 'quiver_admin',
      password: required(env, 'SANITIZE_DB_PASSWORD'),
      database,
    },
    pepper,
    outDir: packOut(argv),
    stopAfter: localStop(argv),
  }
}

function errnoOf(error: unknown): number | undefined {
  const errno = (error as { errno?: unknown } | null)?.errno
  return typeof errno === 'number' ? errno : undefined
}

async function refuseAurora(conn: PipelineConn): Promise<void> {
  try {
    await conn.query('SELECT @@aurora_server_id AS aurora_server_id')
  } catch (error) {
    if (errnoOf(error) === UNKNOWN_SYSTEM_VARIABLE) return
    throw new Error(
      'local mode refuses a server that did not answer the aurora probe as plain MySQL',
    )
  }
  throw new Error('local mode refuses an Aurora server')
}

async function refuseCloudServer(conn: PipelineConn): Promise<void> {
  const [rows] = await conn.query(
    'SELECT @@hostname AS hostname, @@version_comment AS version_comment, @@version AS version',
  )
  const row = (Array.isArray(rows) ? rows[0] : undefined) as Record<string, unknown> | undefined
  const seen = [row?.hostname, row?.version_comment, row?.version].map((value) => String(value))
  if (row === undefined || seen.some((value) => CLOUD_MARKER.test(value))) {
    throw new Error('local mode refuses a server that looks like RDS or Aurora')
  }
}

/** Read-only probes. Any other outcome than "plain local MySQL" refuses before a write. */
export async function probeLocalServer(conn: PipelineConn): Promise<void> {
  await refuseAurora(conn)
  await refuseCloudServer(conn)
}

/**
 * `transform --local`: the same transforms and checks as the cloud run, against a MySQL server on
 * this machine, written to a local file pack. No AWS client is built and nothing is uploaded.
 */
export async function transformLocal(
  argv: readonly string[],
  env: Env,
  deps: LocalDeps,
): Promise<SanitizeResult> {
  logInfo(LOCAL_WARNING)
  const settings = localSettings(argv, env, deps.port)
  const conn = await deps.connect(settings.target)
  const result: SanitizeResult = {
    jsonWalkMs: 0,
    smoke: 'not_run',
    packKey: null,
    packSha256: null,
  }
  try {
    await probeLocalServer(conn)
    await sanitizeConnection(
      conn,
      {
        runId: generateRunId(),
        asOf: deps.now?.() ?? new Date(),
        source: 'local',
        mapPath: deps.mapPath,
        determinationPath: deps.determinationPath,
        mysqldumpVersion: deps.mysqldumpVersion,
        getPepper: async () => settings.pepper,
        sanitizerCommit: deps.sanitizerCommit,
        clone: { id: 'local', kind: 'none' },
        mysql: { ...settings.target, host: conn.host },
        pack: { kind: 'file', outDir: settings.outDir },
        populations: deps.populations,
        spawnDump: deps.spawnDump,
        stopAfter: settings.stopAfter,
        documents: deps.documents,
      },
      result,
    )
  } finally {
    await conn.close?.()
  }
  logInfo('local pack written', { packKey: result.packKey, source: 'local' })
  return result
}
