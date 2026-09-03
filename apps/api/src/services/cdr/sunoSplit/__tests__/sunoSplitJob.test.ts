import { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { inboundDropFingerprint } from '../inboundDropFingerprint'
import { runSunoSplitJob, shouldAcceptInboundKey, SUNO_INBOUND_STABILITY_MS } from '../sunoSplitJob'
import type { SunoSplitLogStore, SunoSplitObjectStore } from '../sunoSplitPorts'

const PATIENT_HEADER = 'practice_id,patient_id,patient_updated_at'
const COMPLETE =
  `${PATIENT_HEADER}\n1333,9,2026-09-01 12:00:00\n2001,10,2026-09-01 13:00:00\n`
const MISSING_TRAILING_NEWLINE =
  `${PATIENT_HEADER}\n1333,9,2026-09-01 12:00:00\n2001,10,2026-09-01 13:00:00`
const TRUNCATED_QUOTE = `${PATIENT_HEADER}\n1333,9,"unterminated\n`
const TRUNCATED_MIDFIELD = `${PATIENT_HEADER}\n1333,9,2026-09-0`

async function drain(body: Readable): Promise<void> {
  for await (const _chunk of body) {
    /* consume so the newline counter runs */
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

function storeFor(
  body: string,
  opts?: { versionId?: string; lastModified?: Date; put?: SunoSplitObjectStore['putObject'] },
): SunoSplitObjectStore {
  return {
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
  }
}

describe('shouldAcceptInboundKey', () => {
  it('rejects Sage outbound and split writes', () => {
    expect(shouldAcceptInboundKey('partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv')).toBe(
      true,
    )
    expect(shouldAcceptInboundKey('partners/sage/outbound/export.csv')).toBe(false)
    expect(shouldAcceptInboundKey('cdr/suno/split/practice=1/patient/x.csv')).toBe(false)
  })
})

describe('runSunoSplitJob', () => {
  it('logs incomplete as retryable failed; a later complete version splits all rows', async () => {
    const versions = new Map<string, string>([['v1', TRUNCATED_QUOTE]])
    const puts: string[] = []
    const store: SunoSplitObjectStore = {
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
    }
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
    expect(log.files).toHaveLength(2)
    expect(puts).toHaveLength(2)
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
    const store: SunoSplitObjectStore = {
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
    }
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
    const store: SunoSplitObjectStore = {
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
    }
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

  it('parks hearing_aid with no practice files', async () => {
    const csv = 'Product Id,Patient Id,Hearing Aid\n1,2,yes\n'
    const store: SunoSplitObjectStore = {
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
        throw new Error('HA must not PutObject')
      },
    }
    const log = memoryLog()
    const result = await runSunoSplitJob({
      store,
      log,
      bucket: 'relay',
      now: new Date('2026-09-02T02:10:00Z'),
      stabilityMs: 0,
      graceHours: 6,
    })
    expect(result.outcomes[0]?.action).toBe('parked')
    expect(log.drops[0]!.status).toBe('parked')
    expect(log.files).toHaveLength(0)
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
    const store: SunoSplitObjectStore = {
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
    }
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
    expect(log.drops[0]!.deliveryId).toBe('09_02_2026_02_00_00')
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
    const store: SunoSplitObjectStore = {
      async listInboundCsvs() {
        return []
      },
      async getObjectStream() {
        throw new Error('none')
      },
      async putObject() {},
    }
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
    const store: SunoSplitObjectStore = {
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
    }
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
})
