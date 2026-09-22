import { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { archiveInboundS3Key } from '@quiver/types'
import { inboundDropFingerprint } from '../inboundDropFingerprint'
import { runSunoSplitJob, shouldAcceptInboundKey, SUNO_INBOUND_STABILITY_MS } from '../sunoSplitJob'
import type { SunoSplitLogStore, SunoSplitObjectStore } from '../sunoSplitPorts'

const PATIENT_HEADER = 'practice_id,patient_id,patient_updated_at'
/** Header + trailing CRLF, zero data rows — the observed send-empty shape. */
const HEADER_ONLY_CRLF = `${PATIENT_HEADER}\r\n`
const COMPLETE =
  `${PATIENT_HEADER}\n1333,9,2026-09-01 12:00:00\n2001,10,2026-09-01 13:00:00\n`
/** Extra physical newlines inside a quoted cell — one record, not extra rows. */
const QUOTED_EMBEDDED_NEWLINE =
  `${PATIENT_HEADER},note\n1333,9,2026-09-01 12:00:00,"line1\nline2"\n2001,10,2026-09-01 13:00:00,ok\n`
const LINE_ITEM_CSV = 'practice_id,sale_item_id,item_amount\n1333,91,115.00\n2001,92,25.00\n'
const HEARING_AID_CSV =
  'Product Id,Patient Id,Hearing Aid,Practice Id,Updated At\n1,2,yes,1333,2026-09-01 12:00:00\n3,4,yes,2001,2026-09-01 13:00:00\n'
const MISSING_TRAILING_NEWLINE =
  `${PATIENT_HEADER}\n1333,9,2026-09-01 12:00:00\n2001,10,2026-09-01 13:00:00`
const TRUNCATED_QUOTE = `${PATIENT_HEADER}\n1333,9,"unterminated\n`
const TRUNCATED_MIDFIELD = `${PATIENT_HEADER}\n1333,9,2026-09-0`

async function drain(body: Readable): Promise<void> {
  for await (const _chunk of body) {
    /* consume so the Put record counter runs */
  }
}

function memoryLog(): SunoSplitLogStore & {
  drops: Array<{
    id: number
    slug: string
    fingerprint: string
    status: string
    failureReason: string | null
    rowCount: number
    kind: string
    deliveryId: string | null
    receivedAt: Date
    sourceKey: string
    headerLine: string | null
    headerNewline: '\n' | '\r\n' | null
  }>
  files: Array<{ practiceId: string; rowCount: number }>
} {
  const drops: Array<{
    id: number
    slug: string
    fingerprint: string
    status: string
    failureReason: string | null
    rowCount: number
    kind: string
    deliveryId: string | null
    receivedAt: Date
    sourceKey: string
    headerLine: string | null
    headerNewline: '\n' | '\r\n' | null
  }> = []
  const files: Array<{ practiceId: string; rowCount: number }> = []
  let nextId = 1
  return {
    drops,
    files,
    async findByFingerprint(fingerprint) {
      const row = drops.find((d) => d.fingerprint === fingerprint)
      return row == null
        ? null
        : {
            id: row.id,
            slug: row.slug,
            status: row.status as 'ok' | 'parked' | 'failed',
            failureReason: row.failureReason as never,
          }
    },
    async commitDrop(existingId, row, fileRows) {
      if (existingId != null) {
        const existing = drops.find((d) => d.id === existingId)!
        existing.status = row.status
        existing.failureReason = row.failureReason
        existing.rowCount = row.rowCount
        existing.kind = row.kind
        existing.deliveryId = row.deliveryId
        existing.receivedAt = row.receivedAt
        existing.sourceKey = row.sourceKey
        existing.headerLine = row.headerLine
        existing.headerNewline = row.headerNewline
        files.length = 0
        for (const f of fileRows) {
          files.push({ practiceId: f.sunoPracticeId, rowCount: f.rowCount })
        }
        return { id: existing.id, slug: existing.slug }
      }
      const id = nextId++
      const slug = `drop${id}`
      drops.push({
        id,
        slug,
        fingerprint: row.sourceFingerprint,
        status: row.status,
        failureReason: row.failureReason,
        rowCount: row.rowCount,
        kind: row.kind,
        deliveryId: row.deliveryId,
        receivedAt: row.receivedAt,
        sourceKey: row.sourceKey,
        headerLine: row.headerLine,
        headerNewline: row.headerNewline,
      })
      for (const f of fileRows) {
        files.push({ practiceId: f.sunoPracticeId, rowCount: f.rowCount })
      }
      return { id, slug }
    },
    async listDropsForWarnings() {
      return drops
        .filter((d) => d.status === 'ok' || d.status === 'parked')
        .map((d) => ({
          deliveryId: d.deliveryId,
          receivedAt: d.receivedAt,
          kind: d.kind as never,
        }))
    },
    async listStaleIncompleteDrops(receivedBefore) {
      return drops
        .filter(
          (d) =>
            d.status === 'failed' &&
            d.failureReason === 'incomplete' &&
            d.receivedAt.getTime() <= receivedBefore.getTime(),
        )
        .map((d) => ({ sourceKey: d.sourceKey, receivedAt: d.receivedAt }))
    },
  }
}

function withArchive(
  store: Omit<
    SunoSplitObjectStore,
    'archiveInboundObject' | 'listInboundInbox' | 'getObjectStreamByKey' | 'getArchiveObjectStreamByKey'
  > &
    Partial<
      Pick<
        SunoSplitObjectStore,
        'archiveInboundObject' | 'listInboundInbox' | 'getObjectStreamByKey' | 'getArchiveObjectStreamByKey'
      >
    >,
): SunoSplitObjectStore {
  return {
    archiveInboundObject: async () => {},
    async listInboundInbox() {
      return []
    },
    async getObjectStreamByKey() {
      throw new Error('suno-split test store: getObjectStreamByKey is unused')
    },
    async getArchiveObjectStreamByKey() {
      throw new Error('suno-split test store: getArchiveObjectStreamByKey is unused')
    },
    ...store,
  }
}

function trackingStore(
  body: string,
  opts?: { key?: string; versionId?: string; lastModified?: Date },
): {
  store: SunoSplitObjectStore
  inbound: Set<string>
  archived: string[]
} {
  const key = opts?.key ?? 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv'
  const versionId = opts?.versionId ?? 'v1'
  const inbound = new Set([`${key}\0${versionId}`])
  const archived: string[] = []
  return {
    inbound,
    archived,
    store: {
      async listInboundCsvs() {
        if (!inbound.has(`${key}\0${versionId}`)) return []
        return [
          {
            key,
            lastModified: opts?.lastModified ?? new Date('2026-09-02T02:05:00Z'),
            size: body.length,
            versionId,
          },
        ]
      },
      async getObjectStream() {
        return { body: Readable.from(body), contentLength: Buffer.byteLength(body) }
      },
      async listInboundInbox() {
        return []
      },
      async getObjectStreamByKey() {
        throw new Error('suno-split test store: getObjectStreamByKey is unused')
      },
      async getArchiveObjectStreamByKey() {
        throw new Error('suno-split test store: getArchiveObjectStreamByKey is unused')
      },
      async putObject(_k, stream) {
        await drain(stream)
      },
      async archiveInboundObject(sourceKey, sourceVersionId) {
        inbound.delete(`${sourceKey}\0${sourceVersionId}`)
        archived.push(archiveInboundS3Key({ sourceKey, versionId: sourceVersionId }))
      },
    },
  }
}

function storeFor(
  body: string,
  opts?: { versionId?: string; lastModified?: Date; put?: SunoSplitObjectStore['putObject'] },
): SunoSplitObjectStore {
  return withArchive({
    async listInboundCsvs() {
      return [
        {
          key: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
          lastModified: opts?.lastModified ?? new Date('2026-09-02T02:05:00Z'),
          size: body.length,
          versionId: opts?.versionId ?? 'v1',
        },
      ]
    },
    async getObjectStream() {
      return { body: Readable.from(body), contentLength: Buffer.byteLength(body) }
    },
    async putObject(key, stream, contentLength) {
      if (opts?.put != null) {
        await opts.put(key, stream, contentLength)
        return
      }
      await drain(stream)
    },
  })
}

describe('shouldAcceptInboundKey', () => {
  it('rejects Sage outbound and split writes', () => {
    expect(shouldAcceptInboundKey('partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv')).toBe(
      true,
    )
    expect(shouldAcceptInboundKey('partners/sage/outbound/export.csv')).toBe(false)
    expect(shouldAcceptInboundKey('cdr/suno/split/1/patient/x.csv')).toBe(false)
    expect(shouldAcceptInboundKey('cdr/suno/archive/uploads/patient/x.csv/v1')).toBe(false)
  })
})

describe('runSunoSplitJob', () => {
  it('logs incomplete as retryable failed; a later complete version splits all rows', async () => {
    const versions = new Map<string, string>([['v1', TRUNCATED_QUOTE]])
    const puts: string[] = []
    const store = withArchive({
      async listInboundCsvs() {
        const current = [...versions.keys()].pop()!
        const body = versions.get(current)!
        return [
          {
            key: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
            lastModified: new Date('2026-09-02T02:05:00Z'),
            size: body.length,
            versionId: current,
          },
        ]
      },
      async getObjectStream(_key, versionId) {
        const body = versions.get(versionId)
        if (body == null) throw new Error(`missing version ${versionId}`)
        return { body: Readable.from(body), contentLength: Buffer.byteLength(body) }
      },
      async putObject(key, stream) {
        await drain(stream)
        puts.push(key)
      },
    })
    const log = memoryLog()
    const now = new Date('2026-09-02T02:10:00Z')
    const first = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now,
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(first.outcomes[0]?.action).toBe('failed')
    expect(log.drops).toHaveLength(1)
    expect(log.drops[0]!.failureReason).toBe('incomplete')
    expect(puts).toHaveLength(0)

    versions.set('v2', COMPLETE)
    const second = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now,
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(second.outcomes[0]?.action).toBe('ok')
    expect(log.drops).toHaveLength(2)
    expect(log.drops[1]!.status).toBe('ok')
    expect(log.drops[1]!.rowCount).toBe(2)
    expect(log.drops[1]!.headerLine).toBe(PATIENT_HEADER)
    expect(log.drops[1]!.headerNewline).toBe('\n')
  })

  it('persists header and terminator on a header-only ok drop with zero practice files', async () => {
    const puts: string[] = []
    const store = storeFor(HEADER_ONLY_CRLF, {
      put: async (key, stream) => {
        await drain(stream)
        puts.push(key)
      },
    })
    const log = memoryLog()
    const result = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(result.outcomes[0]?.action).toBe('ok')
    expect(log.drops).toHaveLength(1)
    expect(log.drops[0]!.status).toBe('ok')
    expect(log.drops[0]!.rowCount).toBe(0)
    expect(log.drops[0]!.headerLine).toBe(PATIENT_HEADER)
    expect(log.drops[0]!.headerNewline).toBe('\r\n')
    expect(log.files).toEqual([])
    expect(puts).toEqual([])
  })

  it('persists a patient header longer than varchar(1024) without truncating', async () => {
    const longHeader = `${PATIENT_HEADER},${Array.from({ length: 160 }, (_, i) => `extra_${i}`).join(',')}`
    expect(longHeader.length).toBeGreaterThan(1024)
    const body = `${longHeader}\n1333,9,2026-09-01 12:00:00\n`
    const log = memoryLog()
    const result = await runSunoSplitJob({
      store: storeFor(body),
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(result.outcomes[0]?.action).toBe('ok')
    expect(log.drops[0]!.headerLine).toBe(longHeader)
    expect(log.drops[0]!.headerLine?.length).toBeGreaterThan(1024)
  })

  it('marks missing trailing newline as retryable incomplete with no puts', async () => {
    const puts: string[] = []
    const store = storeFor(MISSING_TRAILING_NEWLINE, {
      put: async (key, stream) => {
        await drain(stream)
        puts.push(key)
      },
    })
    const log = memoryLog()
    const result = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(result.outcomes[0]?.action).toBe('failed')
    expect(log.drops[0]!.failureReason).toBe('incomplete')
    expect(puts).toHaveLength(0)
  })

  it('retries the same version after incomplete once the file is complete', async () => {
    let body = TRUNCATED_MIDFIELD
    const store = withArchive({
      async listInboundCsvs() {
        return [
          {
            key: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
            lastModified: new Date('2026-09-02T02:05:00Z'),
            size: body.length,
            versionId: 'v1',
          },
        ]
      },
      async getObjectStream() {
        return { body: Readable.from(body), contentLength: Buffer.byteLength(body) }
      },
      async putObject(_key, stream) {
        await drain(stream)
      },
    })
    const log = memoryLog()
    const first = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(first.outcomes[0]).toMatchObject({ action: 'failed' })
    expect(log.drops[0]!.failureReason).toBe('incomplete')

    body = COMPLETE
    const second = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(second.outcomes[0]?.action).toBe('ok')
    expect(log.drops).toHaveLength(1)
    expect(log.drops[0]!.status).toBe('ok')
  })

  it('GetObject is versioned — missing VersionId is a hard error', async () => {
    const store = withArchive({
      async listInboundCsvs() {
        return [
          {
            key: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
            lastModified: new Date('2026-09-02T02:05:00Z'),
            size: COMPLETE.length,
            versionId: 'old-version',
          },
        ]
      },
      async getObjectStream(_key, versionId) {
        if (versionId !== 'old-version') {
          throw new Error('must pass the listed VersionId')
        }
        return { body: Readable.from(COMPLETE), contentLength: Buffer.byteLength(COMPLETE) }
      },
      async putObject(_key, stream) {
        await drain(stream)
      },
    })
    const log = memoryLog()
    const result = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(result.outcomes[0]?.action).toBe('ok')
    expect(log.drops[0]!.fingerprint).toBe(
      inboundDropFingerprint(
        'relay',
        'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
        'old-version',
      ),
    )
  })

  it('resolves a spaced line item_report basename to line_item', async () => {
    const store = withArchive({
      async listInboundCsvs() {
        return [
          {
            key: 'partners/suno/inbound/uploads/line item/line item_report_09_04_2026_04_02_30.csv',
            lastModified: new Date('2026-09-02T02:05:00Z'),
            size: LINE_ITEM_CSV.length,
            versionId: 'li1',
          },
        ]
      },
      async getObjectStream() {
        return {
          body: Readable.from(LINE_ITEM_CSV),
          contentLength: Buffer.byteLength(LINE_ITEM_CSV),
        }
      },
      async putObject(_key, stream) {
        await drain(stream)
      },
    })
    const log = memoryLog()
    const result = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(result.outcomes[0]?.action).toBe('ok')
    expect(log.drops[0]!.kind).toBe('line_item')
    expect(log.drops[0]!.status).toBe('ok')
    expect(log.files).toHaveLength(2)
  })

  it('kind_disagreement when patient headers sit in a line item_report name', async () => {
    const store = withArchive({
      async listInboundCsvs() {
        return [
          {
            key: 'partners/suno/inbound/uploads/line item/line item_report_09_04_2026_04_02_30.csv',
            lastModified: new Date('2026-09-02T02:05:00Z'),
            size: COMPLETE.length,
            versionId: 'li-bad',
          },
        ]
      },
      async getObjectStream() {
        return { body: Readable.from(COMPLETE), contentLength: Buffer.byteLength(COMPLETE) }
      },
      async putObject() {
        throw new Error('must not PutObject on kind_disagreement')
      },
    })
    const log = memoryLog()
    const result = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(result.outcomes[0]?.action).toBe('failed')
    expect(log.drops[0]!.failureReason).toBe('kind_disagreement')
  })

  it('splits a spaced hearing aid_report basename into practice files', async () => {
    const puts: string[] = []
    const store = withArchive({
      async listInboundCsvs() {
        return [
          {
            key: 'partners/suno/inbound/uploads/hearing aid/hearing aid_report_09_04_2026_04_02_40.csv',
            lastModified: new Date('2026-09-02T02:05:00Z'),
            size: HEARING_AID_CSV.length,
            versionId: 'ha-space',
          },
        ]
      },
      async getObjectStream() {
        return {
          body: Readable.from(HEARING_AID_CSV),
          contentLength: Buffer.byteLength(HEARING_AID_CSV),
        }
      },
      async putObject(key, stream) {
        await drain(stream)
        puts.push(key)
      },
    })
    const log = memoryLog()
    const result = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(result.outcomes[0]?.action).toBe('ok')
    expect(log.drops[0]!.kind).toBe('hearing_aid')
    expect(log.drops[0]!.status).toBe('ok')
    expect(log.drops[0]!.deliveryId).toBe('2026_09_04_04_02_40')
    expect(log.files).toHaveLength(2)
    expect(puts.sort()).toEqual([
      'cdr/suno/split/1333/hearing_aid/2026_09_04_04_02_40_ha-space.csv',
      'cdr/suno/split/2001/hearing_aid/2026_09_04_04_02_40_ha-space.csv',
    ])
  })

  it('kind_disagreement when bulk headers sit in a hearing aid_report name', async () => {
    const store = withArchive({
      async listInboundCsvs() {
        return [
          {
            key: 'partners/suno/inbound/uploads/hearing aid/hearing aid_report_09_04_2026_04_02_40.csv',
            lastModified: new Date('2026-09-02T02:05:00Z'),
            size: LINE_ITEM_CSV.length,
            versionId: 'ha-bad',
          },
        ]
      },
      async getObjectStream() {
        return {
          body: Readable.from(LINE_ITEM_CSV),
          contentLength: Buffer.byteLength(LINE_ITEM_CSV),
        }
      },
      async putObject() {
        throw new Error('must not PutObject on kind_disagreement')
      },
    })
    const log = memoryLog()
    const result = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(result.outcomes[0]?.action).toBe('failed')
    expect(log.drops[0]!.failureReason).toBe('kind_disagreement')
    expect(log.drops[0]!.status).not.toBe('parked')
  })

  it('kind_disagreement when hearing_aid is missing Practice Id', async () => {
    const csv = 'Product Id,Patient Id,Hearing Aid\n1,2,yes\n'
    const store = withArchive({
      async listInboundCsvs() {
        return [
          {
            key: 'partners/suno/inbound/hearing_aid_report_09_02_2026_02_00_00.csv',
            lastModified: new Date('2026-09-02T02:05:00Z'),
            size: csv.length,
            versionId: 'ha1',
          },
        ]
      },
      async getObjectStream() {
        return { body: Readable.from(csv), contentLength: Buffer.byteLength(csv) }
      },
      async putObject() {
        throw new Error('must not PutObject on kind_disagreement')
      },
    })
    const log = memoryLog()
    const result = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(result.outcomes[0]?.action).toBe('failed')
    expect(log.drops[0]!.failureReason).toBe('kind_disagreement')
    expect(log.drops[0]!.status).not.toBe('parked')
  })

  it('skips an existing parked drop for the same key and version', async () => {
    const key = 'partners/suno/inbound/hearing_aid_report_09_02_2026_02_00_00.csv'
    const versionId = 'ha-parked'
    let gets = 0
    const store = withArchive({
      async listInboundCsvs() {
        return [
          {
            key,
            lastModified: new Date('2026-09-02T02:05:00Z'),
            size: HEARING_AID_CSV.length,
            versionId,
          },
        ]
      },
      async getObjectStream() {
        gets += 1
        return {
          body: Readable.from(HEARING_AID_CSV),
          contentLength: Buffer.byteLength(HEARING_AID_CSV),
        }
      },
      async putObject() {
        throw new Error('parked drop must not PutObject')
      },
    })
    const log = memoryLog()
    await log.commitDrop(
      null,
      {
        sourceBucket: 'relay',
        sourceKey: key,
        sourceVersionId: versionId,
        sourceFingerprint: inboundDropFingerprint('relay', key, versionId),
        kind: 'hearing_aid',
        deliveryId: '2026_09_02_02_00_00',
        objectBytes: String(HEARING_AID_CSV.length),
        rowCount: 1,
        rowsUnassigned: 0,
        rowsMalformed: 0,
        practiceCount: 0,
        status: 'parked',
        failureReason: null,
        headerLine: null,
        headerNewline: null,
        receivedAt: new Date('2026-09-02T02:05:00Z'),
        splitFinishedAt: new Date('2026-09-02T02:06:00Z'),
      },
      [],
    )
    const result = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(result.outcomes[0]).toMatchObject({ action: 'skipped', reason: 'already-logged' })
    expect(gets).toBe(0)
    expect(log.drops[0]!.status).toBe('parked')
  })

  it('skips objects still inside the 90s stability window', async () => {
    const store = storeFor(COMPLETE, { lastModified: new Date('2026-09-02T02:09:30Z') })
    const log = memoryLog()
    const result = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: SUNO_INBOUND_STABILITY_MS,
      graceHours: 6,
    })
    expect(result.outcomes[0]).toMatchObject({ action: 'skipped', reason: 'unstable' })
    expect(log.drops).toHaveLength(0)
  })

  it('marks put failure retryable and succeeds on the next catch-up', async () => {
    let puts = 0
    const store = storeFor(COMPLETE, {
      put: async (_key, stream) => {
        puts += 1
        if (puts <= 1) throw new Error('s3 unavailable')
        await drain(stream)
      },
    })
    const log = memoryLog()
    const first = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(first.outcomes[0]?.action).toBe('failed')
    expect(log.drops[0]!.status).toBe('failed')
    expect(log.drops[0]!.failureReason).toBe('put_failed')

    const second = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(second.outcomes[0]?.action).toBe('ok')
    expect(log.drops).toHaveLength(1)
    expect(log.drops[0]!.status).toBe('ok')
    expect(log.drops[0]!.failureReason).toBeNull()
    expect(log.files).toHaveLength(2)
  })

  it('accepts a quoted field that contains a newline as one row', async () => {
    const store = storeFor(QUOTED_EMBEDDED_NEWLINE)
    const log = memoryLog()
    const result = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(result.outcomes[0]?.action).toBe('ok')
    expect(log.drops[0]!.status).toBe('ok')
    expect(log.drops[0]!.failureReason).toBeNull()
    expect(log.drops[0]!.rowCount).toBe(2)
    expect(log.files).toHaveLength(2)
    expect(log.files).toEqual(
      expect.arrayContaining([
        { practiceId: '1333', rowCount: 1 },
        { practiceId: '2001', rowCount: 1 },
      ]),
    )
  })

  it('marks count_mismatch when the put stream is not consumed and logs the alarm line', async () => {
    const logs: string[] = []
    const spy = vi.spyOn(console, 'log').mockImplementation((msg: unknown) => {
      logs.push(String(msg))
    })
    const store = storeFor(COMPLETE, {
      put: async () => {
        /* do not drain — recount stays 0 */
      },
    })
    const log = memoryLog()
    const result = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    spy.mockRestore()
    expect(result.outcomes[0]?.action).toBe('failed')
    expect(log.drops[0]!.failureReason).toBe('count_mismatch')
    expect(logs.some((l) => l.includes('reason=count_mismatch'))).toBe(true)
  })

  it('persists unknown_kind as terminal failed with delivery id and does not retry', async () => {
    let gets = 0
    const store = withArchive({
      async listInboundCsvs() {
        return [
          {
            key: 'partners/suno/inbound/mystery_report_09_02_2026_02_00_00.csv',
            lastModified: new Date('2026-09-02T02:05:00Z'),
            size: 20,
            versionId: 'v1',
          },
        ]
      },
      async getObjectStream() {
        gets += 1
        return { body: Readable.from('not_a_known_header\n1\n'), contentLength: 20 }
      },
      async putObject() {},
    })
    const log = memoryLog()
    const first = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(first.outcomes[0]?.action).toBe('failed')
    expect(log.drops[0]!.failureReason).toBe('unknown_kind')
    expect(log.drops[0]!.deliveryId).toBe('2026_09_02_02_00_00')
    expect(log.drops[0]!.kind).toBe('unknown')

    const second = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(second.outcomes[0]).toMatchObject({ action: 'skipped', reason: 'terminal-failed' })
    expect(gets).toBe(1)
  })

  it('emits incomplete_stale for a drop older than grace', async () => {
    const logs: string[] = []
    const spy = vi.spyOn(console, 'log').mockImplementation((msg: unknown) => {
      logs.push(String(msg))
    })
    const store = withArchive({
      async listInboundCsvs() {
        return []
      },
      async getObjectStream() {
        throw new Error('none')
      },
      async putObject() {},
    })
    const log = memoryLog()
    await log.commitDrop(
      null,
      {
        sourceBucket: 'relay',
        sourceKey: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
        sourceVersionId: 'v1',
        sourceFingerprint: 'abc',
        kind: 'patient',
        deliveryId: '09_02_2026_02_00_00',
        objectBytes: '10',
        rowCount: 0,
        rowsUnassigned: 0,
        rowsMalformed: 0,
        practiceCount: 0,
        status: 'failed',
        failureReason: 'incomplete',
        headerLine: null,
        headerNewline: null,
        receivedAt: new Date('2026-09-01T20:00:00Z'),
        splitFinishedAt: new Date('2026-09-01T20:00:00Z'),
      },
      [],
    )
    await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T08:00:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    spy.mockRestore()
    expect(logs.some((l) => l.includes('reason=incomplete_stale'))).toBe(true)
  })

  it('continues to the next object when one get throws', async () => {
    const store = withArchive({
      async listInboundCsvs() {
        return [
          {
            key: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
            lastModified: new Date('2026-09-02T02:05:00Z'),
            size: COMPLETE.length,
            versionId: 'v1',
          },
          {
            key: 'partners/suno/inbound/nested/patient_report_09_02_2026_02_00_01.csv',
            lastModified: new Date('2026-09-02T02:05:00Z'),
            size: COMPLETE.length,
            versionId: 'v1',
          },
        ]
      },
      async getObjectStream(key) {
        if (key === 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv') {
          throw new Error('s3 get failed')
        }
        return { body: Readable.from(COMPLETE), contentLength: Buffer.byteLength(COMPLETE) }
      },
      async putObject(_key, stream) {
        await drain(stream)
      },
    })
    const log = memoryLog()
    const result = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(result.runErrors).toBe(1)
    expect(result.outcomes.map((o) => o.action)).toEqual(['failed', 'ok'])
    expect(log.drops[0]!.failureReason).toBe('internal_error')
    expect(log.drops[1]!.status).toBe('ok')
  })

  it('moves an ok inbound object to the archive prefix', async () => {
    const key = 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv'
    const { store, inbound, archived } = trackingStore(COMPLETE)
    const log = memoryLog()
    const result = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(result.outcomes[0]?.action).toBe('ok')
    expect(log.drops[0]!.status).toBe('ok')
    expect(inbound.size).toBe(0)
    expect(archived).toEqual([archiveInboundS3Key({ sourceKey: key, versionId: 'v1' })])
  })

  it('leaves failed and incomplete inbound objects in place', async () => {
    const { store, inbound, archived } = trackingStore(TRUNCATED_QUOTE)
    const log = memoryLog()
    const result = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(result.outcomes[0]?.action).toBe('failed')
    expect(log.drops[0]!.failureReason).toBe('incomplete')
    expect(inbound.size).toBe(1)
    expect(archived).toEqual([])
  })

  it('heals a leftover inbound object when the drop is already ok', async () => {
    const key = 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv'
    const versionId = 'v1'
    const { store, inbound, archived } = trackingStore(COMPLETE)
    const log = memoryLog()
    await log.commitDrop(
      null,
      {
        sourceBucket: 'relay',
        sourceKey: key,
        sourceVersionId: versionId,
        sourceFingerprint: inboundDropFingerprint('relay', key, versionId),
        kind: 'patient',
        deliveryId: '2026_09_02_02_00_00',
        objectBytes: String(COMPLETE.length),
        rowCount: 2,
        rowsUnassigned: 0,
        rowsMalformed: 0,
        practiceCount: 2,
        status: 'ok',
        failureReason: null,
        headerLine: PATIENT_HEADER,
        headerNewline: '\n',
        receivedAt: new Date('2026-09-02T02:05:00Z'),
        splitFinishedAt: new Date('2026-09-02T02:06:00Z'),
      },
      [],
    )
    const first = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(first.outcomes[0]).toMatchObject({ action: 'skipped', reason: 'already-logged' })
    expect(inbound.size).toBe(0)
    expect(archived).toEqual([archiveInboundS3Key({ sourceKey: key, versionId })])

    const second = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(second.outcomes).toEqual([])
    expect(inbound.size).toBe(0)
    expect(archived).toHaveLength(1)
  })

  it('does not archive a historical parked skip', async () => {
    const key = 'partners/suno/inbound/hearing_aid_report_09_02_2026_02_00_00.csv'
    const versionId = 'ha-parked'
    const { store, inbound, archived } = trackingStore(HEARING_AID_CSV, { key, versionId })
    const log = memoryLog()
    await log.commitDrop(
      null,
      {
        sourceBucket: 'relay',
        sourceKey: key,
        sourceVersionId: versionId,
        sourceFingerprint: inboundDropFingerprint('relay', key, versionId),
        kind: 'hearing_aid',
        deliveryId: '2026_09_02_02_00_00',
        objectBytes: String(HEARING_AID_CSV.length),
        rowCount: 1,
        rowsUnassigned: 0,
        rowsMalformed: 0,
        practiceCount: 0,
        status: 'parked',
        failureReason: null,
        headerLine: null,
        headerNewline: null,
        receivedAt: new Date('2026-09-02T02:05:00Z'),
        splitFinishedAt: new Date('2026-09-02T02:06:00Z'),
      },
      [],
    )
    const result = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(result.outcomes[0]).toMatchObject({ action: 'skipped', reason: 'already-logged' })
    expect(inbound.size).toBe(1)
    expect(archived).toEqual([])
    expect(log.drops[0]!.status).toBe('parked')
  })

  it('keeps the drop ok when archive throws', async () => {
    const logs: string[] = []
    const spy = vi.spyOn(console, 'log').mockImplementation((msg: unknown) => {
      logs.push(String(msg))
    })
    const store = withArchive({
      async listInboundCsvs() {
        return [
          {
            key: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
            lastModified: new Date('2026-09-02T02:05:00Z'),
            size: COMPLETE.length,
            versionId: 'v1',
          },
        ]
      },
      async getObjectStream() {
        return { body: Readable.from(COMPLETE), contentLength: Buffer.byteLength(COMPLETE) }
      },
      async putObject(_key, stream) {
        await drain(stream)
      },
      async archiveInboundObject() {
        throw new Error('copy denied')
      },
    })
    const log = memoryLog()
    const result = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    spy.mockRestore()
    expect(result.outcomes[0]?.action).toBe('ok')
    expect(log.drops[0]!.status).toBe('ok')
    expect(log.drops[0]!.failureReason).toBeNull()
    expect(logs.some((l) => l.includes('archive_failed') && l.includes('version=v1'))).toBe(true)
  })
})
