import { createHash, type Hash } from 'node:crypto'
import { pipeline } from 'node:stream/promises'
import { Readable, PassThrough, Transform } from 'node:stream'
import { createGzip, type Gzip } from 'node:zlib'
import type { S3Client } from '@aws-sdk/client-s3'
import { spawn } from 'node:child_process'
import { logInfo } from '../log.js'
import { asRow, type SqlConn } from '../sqlConn.js'
import type { MapFile } from '../map/mapSchema.js'
import { assertIdent } from '../ident.js'
import {
  deleteRowsTables,
  ignoreTables,
  pass1Args,
  pass2Args,
  tlsClientArgs,
} from './mysqldumpArgs.js'
import { assertExpertGate } from './expertGate.js'
import { definerStrip } from './definerStrip.js'
import { mysqlDefaultsFile } from '../mysqlDefaults.js'
import { startUpload, uploadStream, type StartedUpload } from './uploadStream.js'

const STDERR_CAP = 4096

export interface DumpStream extends Readable {
  exitCode?: Promise<number | null>
}

export interface PackManifest {
  run_id: string
  map_version: number
  map_sha256: string
  sanitizer_commit: string
  clone_id: string
  clone_kind: 'clone' | 'snapshot'
  as_of: string
  smoke: 'pass'
  sha256: string
}

export interface MysqlDumpTarget {
  host: string
  user: string
  password: string
  database: string
}

export type DumpSpawn = (args: readonly string[]) => DumpStream | Readable

export interface PackInput {
  conn: SqlConn
  map: MapFile
  mapSha256: string
  determinationPath: string
  smoke: string
  runId: string
  cloneId: string
  cloneKind: 'clone' | 'snapshot'
  asOf: string
  sanitizerCommit: string
  bucket: string
  kmsKeyId: string
  mysql: MysqlDumpTarget
  s3: S3Client
  spawnDump?: DumpSpawn
  putBody?: (key: string, body: Readable) => Promise<void>
}

function hashTee(hash: Hash): Transform {
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      hash.update(chunk)
      cb(null, chunk)
    },
  })
}

function exitOf(source: Readable): Promise<number | null> {
  const coded = source as DumpStream
  return coded.exitCode ?? Promise.resolve(0)
}

function boundStderr(stream: Readable): void {
  let kept = 0
  stream.on('data', (chunk: Buffer | string) => {
    kept += typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length
    if (kept > STDERR_CAP) stream.destroy()
  })
  stream.on('error', () => undefined)
}

export function spawnMysqldump(args: readonly string[]): DumpStream {
  const child = spawn('mysqldump', [...args], { stdio: ['ignore', 'pipe', 'pipe'] })
  if (!child.stdout) throw new Error('mysqldump produced no stdout')
  if (child.stderr) boundStderr(child.stderr)
  const stdout = child.stdout as DumpStream
  stdout.exitCode = new Promise((resolve) => {
    child.once('error', () => {
      stdout.destroy()
      resolve(null)
    })
    child.once('close', (code) => resolve(code))
  })
  return stdout
}

async function liveTables(conn: SqlConn): Promise<string[]> {
  const rows = await conn.query(
    'SELECT TABLE_NAME AS name FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE()',
  )
  return rows.map((row) => String(asRow(row).name))
}

function dumpArgs(
  mysql: MysqlDumpTarget,
  flags: readonly string[],
  defaultsFile: string,
): string[] {
  assertIdent(mysql.database)
  return [
    `--defaults-extra-file=${defaultsFile}`,
    '--host',
    mysql.host,
    '--user',
    mysql.user,
    ...tlsClientArgs(),
    ...flags,
  ]
}

async function pipeDump(source: Readable, dest: PassThrough): Promise<void> {
  await pipeline([source, definerStrip(), dest], { end: false })
  const code = await exitOf(source)
  if (code !== 0) throw new Error(`mysqldump exited ${code ?? 'null'}`)
}

function beginUpload(input: PackInput, body: Readable, key: string): StartedUpload {
  if (input.putBody)
    return {
      done: input.putBody(key, body),
      abort: async () => {
        body.destroy()
      },
    }
  return startUpload(input.s3, input.bucket, key, body, input.kmsKeyId)
}

function openDump(spawn: DumpSpawn, args: string[], sources: Readable[]): Readable {
  const source = spawn(args)
  sources.push(source)
  return source
}

async function writeDumps(
  input: PackInput,
  gzip: Gzip,
  defaultsPath: string,
  ignored: readonly string[],
  deleted: readonly string[],
  sources: Readable[],
): Promise<void> {
  const spawn = input.spawnDump ?? spawnMysqldump
  const pass1 = dumpArgs(input.mysql, pass1Args(input.mysql.database, ignored), defaultsPath)
  const pass2 = dumpArgs(input.mysql, pass2Args(input.mysql.database, deleted), defaultsPath)
  await pipeDump(openDump(spawn, pass1, sources), gzip)
  await pipeDump(openDump(spawn, pass2, sources), gzip)
  gzip.end()
}

async function stopPack(
  upload: StartedUpload,
  gzip: Gzip,
  body: PassThrough,
  sources: readonly Readable[],
): Promise<void> {
  for (const source of sources) source.destroy()
  gzip.destroy()
  body.destroy()
  await upload.abort().catch(() => undefined)
}

function buildManifest(input: PackInput, sha256: string): PackManifest {
  return {
    run_id: input.runId,
    map_version: input.map.map_version,
    map_sha256: input.mapSha256,
    sanitizer_commit: input.sanitizerCommit,
    clone_id: input.cloneId,
    clone_kind: input.cloneKind,
    as_of: input.asOf,
    smoke: 'pass',
    sha256,
  }
}

async function uploadManifest(
  input: PackInput,
  manifest: PackManifest,
  put: PackInput['putBody'],
): Promise<void> {
  const body = Readable.from([Buffer.from(JSON.stringify(manifest))])
  const key = `packs/${input.runId}.manifest.json`
  if (put) await put(key, body)
  else await uploadStream(input.s3, input.bucket, key, body, input.kmsKeyId)
}

/**
 * Stream pass 1 then pass 2 through definerStrip, gzip, a SHA-256 tee, and S3.
 * The dump is not written to disk.
 */
export async function packDump(input: PackInput): Promise<PackManifest> {
  assertExpertGate({
    smoke: input.smoke,
    mapVersion: input.map.map_version,
    mapSha256: input.mapSha256,
    determinationPath: input.determinationPath,
  })
  const tables = await liveTables(input.conn)
  const ignored = ignoreTables(input.map, tables)
  const deleted = deleteRowsTables(input.map)
  const defaults = mysqlDefaultsFile(input.mysql.password)
  const gzip = createGzip()
  const hash = createHash('sha256')
  const body = new PassThrough()
  const key = `packs/${input.runId}.sql.gz`
  const sources: Readable[] = []
  const upload = beginUpload(input, body, key)
  const flowing = pipeline(gzip, hashTee(hash), body)
  const writing = writeDumps(input, gzip, defaults.path, ignored, deleted, sources)
  try {
    await Promise.all([upload.done, flowing, writing])
    const manifest = buildManifest(input, hash.digest('hex'))
    await uploadManifest(input, manifest, input.putBody)
    logInfo('pack uploaded', { key, cloneId: input.cloneId })
    return manifest
  } catch (error) {
    await stopPack(upload, gzip, body, sources)
    await Promise.allSettled([upload.done, flowing, writing])
    throw error
  } finally {
    defaults.remove()
  }
}
