import { createReadStream } from 'node:fs'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Transform, type Readable } from 'node:stream'
import {
  isRetryableInboundFailure,
  isSunoInboundKey,
  parseSunoVendorFilename,
  practiceFileS3Key,
  inboundRowCountOk,
  type CdrInboundMissingTypeWarning,
  type SunoInboundDropKind,
  type SunoInboundFailureReason,
} from '@quiver/types'
import { inboundDropFingerprint } from './inboundDropFingerprint'
import { computeMissingTypeWarnings, warningLookbackStartUtc } from './missingTypeWarnings'
import { streamSplitSunoCsv } from './sunoStreamSplit'
import type {
  SunoSplitDropInsert,
  SunoSplitExistingDrop,
  SunoSplitLogStore,
  SunoSplitObjectStore,
} from './sunoSplitPorts'

export const SUNO_INBOUND_STABILITY_MS = 90_000

export type SunoSplitJobDeps = {
  store: SunoSplitObjectStore
  log: SunoSplitLogStore
  bucket: string
  now?: Date
  stabilityMs?: number
  graceHours: number
  shouldStop?: () => boolean
}

export type SunoSplitObjectOutcome =
  | { key: string; versionId: string; action: 'skipped'; reason: string }
  | { key: string; versionId: string; action: 'ok' | 'parked' | 'failed'; dropSlug: string }

export type SunoSplitJobResult = {
  outcomes: SunoSplitObjectOutcome[]
  missingTypeWarnings: CdrInboundMissingTypeWarning[]
  runErrors: number
}

function logIds(message: string): void {
  console.log(`[suno-split] ${message}`)
}

export function shouldAcceptInboundKey(key: string): boolean {
  return isSunoInboundKey(key) && key.toLowerCase().endsWith('.csv')
}

function shouldSkipExisting(existing: SunoSplitExistingDrop): boolean {
  if (existing.status === 'ok' || existing.status === 'parked') return true
  if (existing.status !== 'failed') return false
  if (existing.failureReason == null) return false
  return !isRetryableInboundFailure(existing.failureReason)
}

function countNewlines(source: NodeJS.ReadableStream): {
  stream: Transform
  getCount: () => number
} {
  let count = 0
  const transform = new Transform({
    transform(chunk, _enc, cb) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      for (let i = 0; i < buf.length; i++) {
        if (buf[i] === 0x0a) count += 1
      }
      cb(null, chunk)
    },
  })
  source.pipe(transform)
  return { stream: transform, getCount: () => count }
}

export async function runSunoSplitJob(deps: SunoSplitJobDeps): Promise<SunoSplitJobResult> {
  const now = deps.now ?? new Date()
  const stabilityMs = deps.stabilityMs ?? SUNO_INBOUND_STABILITY_MS
  const objects = await deps.store.listInboundCsvs()
  const outcomes: SunoSplitObjectOutcome[] = []
  let runErrors = 0

  for (const obj of objects) {
    if (deps.shouldStop?.() === true) {
      logIds(`stop requested; remaining objects deferred`)
      break
    }
    if (!shouldAcceptInboundKey(obj.key)) {
      outcomes.push({
        key: obj.key,
        versionId: obj.versionId,
        action: 'skipped',
        reason: 'not-inbound-csv',
      })
      continue
    }
    if (now.getTime() - obj.lastModified.getTime() < stabilityMs) {
      logIds(`skip key=${obj.key} version=${obj.versionId} reason=unstable`)
      outcomes.push({
        key: obj.key,
        versionId: obj.versionId,
        action: 'skipped',
        reason: 'unstable',
      })
      continue
    }
    const fingerprint = inboundDropFingerprint(deps.bucket, obj.key, obj.versionId)
    const existing = await deps.log.findByFingerprint(fingerprint)
    if (existing != null && shouldSkipExisting(existing)) {
      outcomes.push({
        key: obj.key,
        versionId: obj.versionId,
        action: 'skipped',
        reason: existing.status === 'failed' ? 'terminal-failed' : 'already-logged',
      })
      continue
    }

    try {
      const outcome = await splitOneObject(deps, obj, fingerprint, existing)
      outcomes.push(outcome)
    } catch (err) {
      runErrors += 1
      const errorName = err instanceof Error ? err.name : 'Error'
      logIds(`failed key=${obj.key} version=${obj.versionId} reason=internal_error errorName=${errorName}`)
      try {
        const { deliveryId, filenameKind } = parseSunoVendorFilename(obj.key)
        const drop = await deps.log.commitDrop(
          existing?.id ?? null,
          {
            ...dropBase(deps, obj, fingerprint, obj.lastModified, new Date()),
            kind: filenameKind ?? 'unknown',
            deliveryId,
            rowCount: 0,
            rowsUnassigned: 0,
            rowsMalformed: 0,
            practiceCount: 0,
            status: 'failed',
            failureReason: 'internal_error',
          },
          [],
        )
        outcomes.push({
          key: obj.key,
          versionId: obj.versionId,
          action: 'failed',
          dropSlug: drop.slug,
        })
      } catch (commitErr) {
        const cmsg = commitErr instanceof Error ? commitErr.message : String(commitErr)
        logIds(`failed key=${obj.key} version=${obj.versionId} reason=internal_error commit=${cmsg}`)
        outcomes.push({
          key: obj.key,
          versionId: obj.versionId,
          action: 'skipped',
          reason: 'internal_error',
        })
      }
    }
  }

  const staleCutoff = new Date(now.getTime() - deps.graceHours * 60 * 60 * 1000)
  const stale = await deps.log.listStaleIncompleteDrops(staleCutoff)
  for (const row of stale) {
    const ageMs = now.getTime() - row.receivedAt.getTime()
    logIds(`failed key=${row.sourceKey} reason=incomplete_stale age=${ageMs}`)
  }

  const warningDrops = await deps.log.listDropsForWarnings(warningLookbackStartUtc(now))
  const missingTypeWarnings = computeMissingTypeWarnings({
    drops: warningDrops,
    now,
    graceHours: deps.graceHours,
  })
  for (const w of missingTypeWarnings) {
    logIds(
      `missing-type night=${w.nightKey} kinds=${w.missingKinds.join(',')} noDrop=${w.noDrop}`,
    )
  }

  return { outcomes, missingTypeWarnings, runErrors }
}

function dropBase(
  deps: SunoSplitJobDeps,
  obj: { key: string; size: number; versionId: string },
  fingerprint: string,
  receivedAt: Date,
  splitFinishedAt: Date,
): Pick<
  SunoSplitDropInsert,
  | 'sourceBucket'
  | 'sourceKey'
  | 'sourceVersionId'
  | 'sourceFingerprint'
  | 'objectBytes'
  | 'receivedAt'
  | 'splitFinishedAt'
> {
  return {
    sourceBucket: deps.bucket,
    sourceKey: obj.key,
    sourceVersionId: obj.versionId,
    sourceFingerprint: fingerprint,
    objectBytes: String(obj.size),
    receivedAt,
    splitFinishedAt,
  }
}

async function splitOneObject(
  deps: SunoSplitJobDeps,
  obj: { key: string; size: number; versionId: string; lastModified: Date },
  fingerprint: string,
  existing: SunoSplitExistingDrop | null,
): Promise<SunoSplitObjectOutcome> {
  const tempDir = await mkdtemp(path.join(tmpdir(), 'suno-split-'))
  const existingId = existing?.id ?? null
  const receivedAt = obj.lastModified
  let inboundBody: Readable | null = null
  try {
    const source = await deps.store.getObjectStream(obj.key, obj.versionId)
    inboundBody = source.body
    const split = await streamSplitSunoCsv({
      source: source.body,
      objectKey: obj.key,
      tempDir,
      contentLength: source.contentLength,
    })
    if (!split.ok) {
      const { deliveryId, filenameKind } = parseSunoVendorFilename(obj.key)
      const reason: SunoInboundFailureReason = split.failure.reason
      const kind: SunoInboundDropKind =
        split.failure.headerKind ?? filenameKind ?? 'unknown'
      if (reason === 'unknown_kind' || reason === 'kind_disagreement') {
        if (split.failure.missingHeaders.length > 0) {
          logIds(
            `failed key=${obj.key} version=${obj.versionId} reason=${reason} missing=${split.failure.missingHeaders.join(',')}`,
          )
        }
      }
      const drop = await deps.log.commitDrop(
        existingId,
        {
          ...dropBase(deps, obj, fingerprint, receivedAt, new Date()),
          kind,
          deliveryId,
          rowCount: 0,
          rowsUnassigned: 0,
          rowsMalformed: 0,
          practiceCount: 0,
          status: 'failed',
          failureReason: reason,
        },
        [],
      )
      logIds(`failed key=${obj.key} version=${obj.versionId} reason=${reason} drop=${drop.slug}`)
      return {
        key: obj.key,
        versionId: obj.versionId,
        action: 'failed',
        dropSlug: drop.slug,
      }
    }

    const result = split.result
    if (result.parked) {
      const drop = await deps.log.commitDrop(
        existingId,
        {
          ...dropBase(deps, obj, fingerprint, receivedAt, new Date()),
          kind: result.kind,
          deliveryId: result.deliveryId,
          rowCount: result.rowCount,
          rowsUnassigned: 0,
          rowsMalformed: 0,
          practiceCount: 0,
          status: 'parked',
          failureReason: null,
        },
        [],
      )
      logIds(
        `parked key=${obj.key} version=${obj.versionId} kind=${result.kind} rows=${result.rowCount} drop=${drop.slug}`,
      )
      return {
        key: obj.key,
        versionId: obj.versionId,
        action: 'parked',
        dropSlug: drop.slug,
      }
    }

    const deliveryId = result.deliveryId ?? 'undated'
    const fileStatuses: Array<{
      slice: (typeof result.slices)[number]
      status: 'ok' | 'failed'
      recountedRows: number
      bytesMatch: boolean
    }> = []
    for (const slice of result.slices) {
      const splitKey = practiceFileS3Key({
        sunoPracticeId: slice.sunoPracticeId,
        kind: result.kind,
        deliveryId,
        versionId: obj.versionId,
      })
      const st = await stat(slice.tempPath)
      const bytesMatch = slice.bytesWritten === st.size
      if (!bytesMatch) {
        logIds(
          `failed practice=${slice.sunoPracticeId} kind=${result.kind} version=${obj.versionId} reason=count_mismatch bytesWritten=${slice.bytesWritten} size=${st.size}`,
        )
      }
      try {
        const { stream, getCount } = countNewlines(createReadStream(slice.tempPath))
        await deps.store.putObject(splitKey, stream, st.size)
        const lines = getCount()
        const recountedRows = Math.max(0, lines - 1)
        if (lines !== slice.rowCount + 1) {
          logIds(
            `failed practice=${slice.sunoPracticeId} kind=${result.kind} version=${obj.versionId} reason=count_mismatch lines=${lines} rows=${slice.rowCount}`,
          )
        }
        fileStatuses.push({ slice, status: 'ok', recountedRows, bytesMatch })
        logIds(
          `wrote practice=${slice.sunoPracticeId} kind=${result.kind} rows=${slice.rowCount} key=${splitKey}`,
        )
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        logIds(
          `failed practice=${slice.sunoPracticeId} kind=${result.kind} version=${obj.versionId} error=${msg}`,
        )
        fileStatuses.push({ slice, status: 'failed', recountedRows: 0, bytesMatch })
      }
    }

    const anyFileFailed = fileStatuses.some((f) => f.status === 'failed')
    const assigned = fileStatuses.reduce((n, f) => n + f.recountedRows, 0)
    const countOk =
      inboundRowCountOk({
        rowCount: result.rowCount,
        assigned,
        rowsUnassigned: result.rowsUnassigned,
        rowsMalformed: result.rowsMalformed,
      }) &&
      fileStatuses.every(
        (f) => f.bytesMatch && (f.status === 'failed' || f.recountedRows === f.slice.rowCount),
      )

    let failureReason: SunoInboundFailureReason | null = null
    let dropStatus: 'ok' | 'failed' = 'ok'
    if (anyFileFailed) {
      dropStatus = 'failed'
      failureReason = 'put_failed'
    } else if (!countOk) {
      dropStatus = 'failed'
      failureReason = 'count_mismatch'
      logIds(
        `failed key=${obj.key} version=${obj.versionId} reason=count_mismatch rows=${result.rowCount} unassigned=${result.rowsUnassigned} malformed=${result.rowsMalformed}`,
      )
    }

    const drop = await deps.log.commitDrop(
      existingId,
      {
        ...dropBase(deps, obj, fingerprint, receivedAt, new Date()),
        kind: result.kind,
        deliveryId: result.deliveryId,
        rowCount: result.rowCount,
        rowsUnassigned: result.rowsUnassigned,
        rowsMalformed: result.rowsMalformed,
        practiceCount: fileStatuses.filter((f) => f.status === 'ok').length,
        status: dropStatus,
        failureReason,
      },
      fileStatuses.map((file) => ({
        sunoPracticeId: file.slice.sunoPracticeId,
        kind: result.kind,
        splitS3Key: practiceFileS3Key({
          sunoPracticeId: file.slice.sunoPracticeId,
          kind: result.kind,
          deliveryId,
          versionId: obj.versionId,
        }),
        rowCount: file.slice.rowCount,
        minSourceUpdatedAt: file.slice.minSourceUpdatedAt,
        maxSourceUpdatedAt: file.slice.maxSourceUpdatedAt,
        status: file.status,
      })),
    )

    logIds(
      `done key=${obj.key} version=${obj.versionId} drop=${drop.slug} status=${dropStatus} practices=${result.slices.length}`,
    )
    return {
      key: obj.key,
      versionId: obj.versionId,
      action: dropStatus === 'ok' ? 'ok' : 'failed',
      dropSlug: drop.slug,
    }
  } finally {
    if (inboundBody != null && !inboundBody.destroyed) {
      inboundBody.destroy()
    }
    await rm(tempDir, { recursive: true, force: true }).catch(() => undefined)
  }
}
