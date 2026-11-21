import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { gunzipSync } from 'node:zlib'
import { spawn } from 'node:child_process'
import { logInfo } from '../log.js'
import type { SqlConn } from '../sqlConn.js'
import { mysqlDefaultsFile } from '../mysqlDefaults.js'
import { assertLocalHost, isLocalHost } from '../localHost.js'
import { extractPack } from '../pack/packArchive.js'
import { tlsClientArgs } from '../pack/mysqldumpArgs.js'
import { applyDevOperator } from './devOperator.js'

export async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

/** A restore to a named host must verify the server certificate. Loopback stays plain. */
export function restoreTlsArgs(host: string, caPath = process.env.DB_SSL_CA_PATH): string[] {
  if (isLocalHost(host)) return []
  if (caPath == null || caPath.length === 0) {
    throw new Error('restore to a non-local host needs DB_SSL_CA_PATH')
  }
  return tlsClientArgs(caPath, 'VERIFY_IDENTITY')
}

/** edge-case-report.json from a fetched pack. The pack is gzip of the framed members. */
export async function readPackReport(packPath: string): Promise<string> {
  return extractPack(gunzipSync(await readFile(packPath))).report
}

async function sqlFromPack(packPath: string): Promise<Buffer> {
  return extractPack(gunzipSync(await readFile(packPath))).sql
}

export async function importMysqlCli(
  packPath: string,
  target: {
    host: string
    port?: number
    user: string
    password: string
    database: string
  },
): Promise<void> {
  const tlsArgs = restoreTlsArgs(target.host)
  const defaults = mysqlDefaultsFile(target.password)
  try {
    const child = spawn(
      'mysql',
      [
        `--defaults-extra-file=${defaults.path}`,
        '--host',
        target.host,
        '--port',
        String(target.port ?? 3306),
        ...tlsArgs,
        '--user',
        target.user,
        target.database,
      ],
      { stdio: ['pipe', 'ignore', 'pipe'] },
    )
    const stderr: Buffer[] = []
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < 8) stderr.push(chunk)
    })
    child.on('error', (err) => child.stdin?.destroy(err))
    const closed = new Promise<number>((resolve) => {
      child.on('close', (status) => resolve(status ?? 1))
    })
    await pipeline(Readable.from([await sqlFromPack(packPath)]), child.stdin)
    const code = await closed
    if (code !== 0) {
      const detail = Buffer.concat(stderr).toString('utf8').trim().slice(0, 400)
      throw new Error(
        detail.length > 0
          ? `mysql import exited ${code}: ${detail}`
          : `mysql import exited ${code}`,
      )
    }
  } finally {
    defaults.remove()
  }
}

export interface RestoreInput {
  packPath: string
  manifestPath: string
  host: string
  verifyOnly?: boolean
  /** Write edge-case-report.json to stdout and do not import. */
  printReport?: boolean
  devOperatorEmail?: string
  importPack?: (packPath: string) => Promise<void>
  mysql?: { host: string; port?: number; user: string; password: string; database: string }
  conn?: SqlConn
}

interface ManifestSha {
  sha256?: string
  source?: unknown
}

/** `prod-clone`, `local`, or `unlabelled` for a pack written before the label existed. */
export function manifestSource(manifest: { source?: unknown }): string {
  return manifest.source === 'prod-clone' || manifest.source === 'local'
    ? manifest.source
    : 'unlabelled'
}

/** Recompute SHA-256 and refuse before import when the digest differs. */
export async function restorePack(input: RestoreInput): Promise<void> {
  const raw = await readFile(input.manifestPath, 'utf8')
  const manifest = JSON.parse(raw) as ManifestSha
  const actual = await sha256File(input.packPath)
  if (!manifest.sha256 || actual !== manifest.sha256) throw new Error('pack sha256 mismatch')
  const source = manifestSource(manifest)
  logInfo(`PACK SOURCE: ${source.toUpperCase()}`, { source })
  if (input.printReport) {
    process.stdout.write(await readPackReport(input.packPath))
    return
  }
  if (input.verifyOnly) {
    logInfo('pack digest verified', { host: input.host })
    return
  }
  if (input.devOperatorEmail !== undefined) assertLocalHost(input.host)
  if (input.devOperatorEmail !== undefined && !input.conn)
    throw new Error('dev-operator needs a connection')
  if (input.importPack) await input.importPack(input.packPath)
  else if (input.mysql) await importMysqlCli(input.packPath, input.mysql)
  else throw new Error('restore needs an importer')
  if (input.devOperatorEmail !== undefined && input.conn) {
    await applyDevOperator(input.conn, input.devOperatorEmail)
  }
}
