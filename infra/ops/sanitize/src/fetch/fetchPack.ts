import { createHash } from 'node:crypto'
import {
  chmodSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { Readable } from 'node:stream'
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { GetCallerIdentityCommand, type STSClient } from '@aws-sdk/client-sts'
import {
  buildFetchOutcome,
  buildFetchPurpose,
  HEX_64,
  RUN_ID,
  type AuditSink,
  type FetchOutcome,
} from '../audit/auditRecord.js'
import { purposeCheck } from '../audit/purposeCheck.js'
import { logInfo } from '../log.js'

export interface FetchDeps {
  /** Built with `fetchS3Client`, so every read is labelled with the run in CloudTrail. */
  s3: S3Client
  sts: STSClient
  /** The audit group. The operator role writes `fetch/*` streams only. */
  audit: AuditSink
  bucket: string
  now?: () => number
}

export interface FetchInput {
  runId: string
  purpose: string
  outDir: string
}

export interface FetchResult {
  packPath: string
  manifestPath: string
  sha256: string
}

/** One S3 client per fetch. The user agent carries the run id into the CloudTrail data event. */
export function fetchS3Client(runId: string, region = 'us-east-2'): S3Client {
  return new S3Client({ region, customUserAgent: `quiver-sanitize-fetch/${runId}` })
}

interface Targets {
  pack: string
  manifest: string
  packTemp: string
  manifestTemp: string
}

function targets(input: FetchInput): Targets {
  const pack = join(input.outDir, `${input.runId}.sql.gz`)
  const manifest = join(input.outDir, `${input.runId}.manifest.json`)
  return { pack, manifest, packTemp: `${pack}.part`, manifestTemp: `${manifest}.part` }
}

/** The first refusals. Nothing is created, read or recorded until these pass. */
function refuseEarly(input: FetchInput, to: Targets): void {
  if (!RUN_ID.test(input.runId)) throw new Error('fetch run id is not the generated format')
  purposeCheck(input.purpose)
  for (const path of [to.pack, to.manifest]) {
    if (existsSync(path)) throw new Error('fetch refuses to overwrite an existing file')
  }
}

/** A deliberate refusal, as opposed to an I/O failure. It is recorded as `refused`. */
class FetchRefusal extends Error {}

interface ManifestFacts {
  sha256: string
  bytes: Buffer
}

/**
 * The manifest holds hashes and labels, never rows. It is read first so a pack that is not a
 * `prod-clone` pack is refused before anything is recorded or downloaded.
 */
async function readManifest(deps: FetchDeps, runId: string): Promise<ManifestFacts> {
  const out = await deps.s3.send(
    new GetObjectCommand({ Bucket: deps.bucket, Key: `packs/${runId}.manifest.json` }),
  )
  if (!out.Body) throw new Error('fetch manifest has no body')
  const bytes = Buffer.from(await out.Body.transformToByteArray())
  const parsed = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>
  if (parsed.run_id !== runId) throw new FetchRefusal('fetch manifest is for a different run')
  if (parsed.source !== 'prod-clone') {
    const label = typeof parsed.source === 'string' ? parsed.source : 'unlabelled'
    throw new FetchRefusal(`fetch refuses a ${label} pack; only prod-clone packs are fetched`)
  }
  if (typeof parsed.sha256 !== 'string' || !HEX_64.test(parsed.sha256)) {
    throw new FetchRefusal('fetch manifest has no pack hash')
  }
  return { sha256: parsed.sha256, bytes }
}

async function callerArn(sts: STSClient): Promise<string> {
  const identity = await sts.send(new GetCallerIdentityCommand({}))
  if (!identity.Arn) throw new Error('fetch cannot name the caller')
  return identity.Arn
}

async function downloadPack(deps: FetchDeps, runId: string, to: Targets): Promise<string> {
  const out = await deps.s3.send(
    new GetObjectCommand({ Bucket: deps.bucket, Key: `packs/${runId}.sql.gz` }),
  )
  if (!out.Body) throw new Error('fetch pack has no body')
  const hash = createHash('sha256')
  const sink = createWriteStream(to.packTemp, { flags: 'wx', mode: 0o600 })
  async function* tee(source: AsyncIterable<Buffer>): AsyncIterable<Buffer> {
    for await (const chunk of source) {
      hash.update(chunk)
      yield chunk
    }
  }
  // The file opens asynchronously. A failure must wait for the stream to close, or the open can
  // finish after the caller removes the temp file and leave a partial pack behind.
  const closed = new Promise<void>((resolve) => sink.once('close', () => resolve()))
  try {
    await pipeline(out.Body as Readable, tee, sink)
  } catch (error) {
    sink.destroy()
    await closed
    throw error
  }
  return hash.digest('hex')
}

function removeTemps(to: Targets): void {
  rmSync(to.packTemp, { force: true })
  rmSync(to.manifestTemp, { force: true })
}

async function recordOutcome(
  deps: FetchDeps,
  stream: string,
  identity: { runId: string; operatorArn: string },
  outcome: FetchOutcome,
  detail: { reason: string | null; packSha256: string | null },
): Promise<void> {
  try {
    await deps.audit.write(
      stream,
      buildFetchOutcome({ ...identity, outcome, ...detail, nowMs: deps.now?.() }),
    )
  } catch {
    logInfo('fetch outcome line not written', { runId: identity.runId })
  }
}

/** Our own refusals say why. Anything else is named by its error code, never its message. */
function reasonOf(error: unknown): string {
  if (error instanceof Error && error.message.startsWith('fetch ')) return error.message
  const code = (error as { code?: unknown } | null)?.code
  if (typeof code === 'string' && /^[A-Z0-9_]+$/.test(code)) return code
  return error instanceof Error ? error.name : 'unknown'
}

async function transfer(deps: FetchDeps, input: FetchInput, to: Targets): Promise<string> {
  const facts = await readManifest(deps, input.runId)
  writeFileSync(to.manifestTemp, facts.bytes, { flag: 'wx', mode: 0o600 })
  const actual = await downloadPack(deps, input.runId, to)
  if (actual !== facts.sha256) throw new Error('fetch pack hash does not match the manifest')
  renameSync(to.packTemp, to.pack)
  try {
    renameSync(to.manifestTemp, to.manifest)
  } catch (error) {
    rmSync(to.pack, { force: true })
    throw error
  }
  return actual
}

/**
 * Download one pack and its manifest to a directory, with the audit trail written first.
 *
 * Order: refusals that need no network, the caller's identity, the purpose record, then the
 * manifest, then the pack. A purpose record that cannot be written stops the fetch before any
 * object is read. Every refusal after the record is written as a `refused` outcome. Files land at
 * their final path only after the pack hash matches the manifest. A failure leaves no file at the
 * final path.
 */
export async function fetchPack(deps: FetchDeps, input: FetchInput): Promise<FetchResult> {
  const to = targets(input)
  refuseEarly(input, to)
  mkdirSync(input.outDir, { recursive: true, mode: 0o700 })
  // mkdir sets the mode only on a new directory. An existing --out is tightened too.
  chmodSync(input.outDir, 0o700)
  const operatorArn = await callerArn(deps.sts)
  const stream = `fetch/${input.runId}/${Math.floor((deps.now?.() ?? Date.now()) / 1000)}`
  await deps.audit.write(
    stream,
    buildFetchPurpose({
      runId: input.runId,
      operatorArn,
      purpose: input.purpose,
      nowMs: deps.now?.(),
    }),
  )
  const identity = { runId: input.runId, operatorArn }
  try {
    const sha256 = await transfer(deps, input, to)
    await recordOutcome(deps, stream, identity, 'downloaded', { reason: null, packSha256: sha256 })
    return { packPath: to.pack, manifestPath: to.manifest, sha256 }
  } catch (error) {
    removeTemps(to)
    const outcome = error instanceof FetchRefusal ? 'refused' : 'failed'
    await recordOutcome(deps, stream, identity, outcome, {
      reason: reasonOf(error),
      packSha256: null,
    })
    throw error
  }
}
