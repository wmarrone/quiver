import { Readable } from 'node:stream'
import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import {
  EHR_SYSTEM_BY_KEY,
  SAGE_OUTBOUND_PREFIX,
  SUNO_ARCHIVE_PREFIX,
  sageOutboundS3Key,
} from '@quiver/types'
import {
  assertSplitGetKey,
  concatPracticeSlices,
  SageHeaderMismatchError,
  SageSplitGoneError,
} from '../sagePublishConcat'
import {
  includedSlicesFromOkDrops,
  publishablePracticeIdsFromListed,
  receivedAtInListWindow,
  sourceSetFingerprint,
} from '../sagePublishInclusion'
import { groupSlices, publishNightKind } from '../sagePublishJob'
import type { SunoSplitObjectStore } from '../../sunoSplit/sunoSplitPorts'

function csvStore(files: Record<string, string>): SunoSplitObjectStore {
  const puts: Array<{ key: string; body: string }> = []
  return {
    async getObjectStreamByKey(key: string) {
      const body = files[key]
      if (body == null) {
        const err = new Error('missing')
        err.name = 'NoSuchKey'
        throw err
      }
      return { body: Readable.from(body), contentLength: Buffer.byteLength(body) }
    },
    async putObject(key: string, body: Readable) {
      const chunks: Buffer[] = []
      for await (const chunk of body) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      }
      puts.push({ key, body: Buffer.concat(chunks).toString('utf8') })
    },
    puts,
  } as unknown as SunoSplitObjectStore & { puts: Array<{ key: string; body: string }> }
}

const header = 'practice_id,sale_id'
const sale1333 = `${header}\n1333,s1\n`
const sale2001 = `${header}\n2001,s2\n`
const saleMismatch = `practice_id,other_id\n1333,x\n`

describe('sage publish decisions', () => {
  it('concatenates raw lines with the first header once', async () => {
    const store = csvStore({
      'cdr/suno/split/1333/sale/a.csv': sale1333,
      'cdr/suno/split/2001/sale/a.csv': sale2001,
    })
    const result = await concatPracticeSlices({
      store,
      splitKeys: ['cdr/suno/split/1333/sale/a.csv', 'cdr/suno/split/2001/sale/a.csv'],
    })
    const text = await readFile(result.tempPath, 'utf8')
    expect(text).toBe('practice_id,sale_id\n1333,s1\n2001,s2\n')
    expect(result.rowCount).toBe(2)
    expect(text).not.toContain('cdr/suno/archive')
  })

  it('fails loud on header mismatch and does not emit a mixed file', async () => {
    const store = csvStore({
      'cdr/suno/split/1333/sale/a.csv': sale1333,
      'cdr/suno/split/2001/sale/a.csv': saleMismatch,
    })
    await expect(
      concatPracticeSlices({
        store,
        splitKeys: ['cdr/suno/split/1333/sale/a.csv', 'cdr/suno/split/2001/sale/a.csv'],
      }),
    ).rejects.toBeInstanceOf(SageHeaderMismatchError)
  })

  it('refuses to Get archive or inbound keys', () => {
    expect(() => assertSplitGetKey(`${SUNO_ARCHIVE_PREFIX}sale.csv/v1`)).toThrow('archive')
    expect(() => assertSplitGetKey('partners/suno/inbound/sale.csv')).toThrow('split-prefix')
  })

  it('Puts sale_report even when line_item has no slices', async () => {
    const store = csvStore({
      'cdr/suno/split/1333/sale/a.csv': sale1333,
    }) as SunoSplitObjectStore & { puts: Array<{ key: string; body: string }> }
    const sale = await publishNightKind({
      store,
      slices: [
        {
          sunoPracticeId: '1333',
          splitS3Key: 'cdr/suno/split/1333/sale/a.csv',
          nightKey: '2026-09-02',
          kind: 'sale',
        },
      ],
      nightKey: '2026-09-02',
      kind: 'sale',
      previousFingerprint: null,
    })
    const line = await publishNightKind({
      store,
      slices: [],
      nightKey: '2026-09-02',
      kind: 'line_item',
      previousFingerprint: null,
    })
    expect(sale.action).toBe('put')
    expect(sale.outboundKey).toBe(sageOutboundS3Key({ kind: 'sale', nightKey: '2026-09-02' }))
    expect(sale.outboundKey).toContain(`${SAGE_OUTBOUND_PREFIX}sale_report_09_02_2026_02_00_00.csv`)
    expect(line.action).toBe('skipped_empty')
    expect(store.puts).toHaveLength(1)
  })

  it('skips Put when the source-set fingerprint matches the last success', async () => {
    const key = 'cdr/suno/split/1333/sale/a.csv'
    const store = csvStore({ [key]: sale1333 }) as SunoSplitObjectStore & {
      puts: Array<{ key: string; body: string }>
    }
    const fp = sourceSetFingerprint([key])
    const outcome = await publishNightKind({
      store,
      slices: [
        { sunoPracticeId: '1333', splitS3Key: key, nightKey: '2026-09-02', kind: 'sale' },
      ],
      nightKey: '2026-09-02',
      kind: 'sale',
      previousFingerprint: fp,
    })
    expect(outcome.action).toBe('skipped_fingerprint')
    expect(store.puts).toHaveLength(0)
  })

  it('Puts again when an allowlist add changes the included key set', async () => {
    const store = csvStore({
      'cdr/suno/split/1333/sale/a.csv': sale1333,
      'cdr/suno/split/2001/sale/a.csv': sale2001,
    }) as SunoSplitObjectStore & { puts: Array<{ key: string; body: string }> }
    const previous = sourceSetFingerprint(['cdr/suno/split/1333/sale/a.csv'])
    const outcome = await publishNightKind({
      store,
      slices: [
        {
          sunoPracticeId: '1333',
          splitS3Key: 'cdr/suno/split/1333/sale/a.csv',
          nightKey: '2026-09-02',
          kind: 'sale',
        },
        {
          sunoPracticeId: '2001',
          splitS3Key: 'cdr/suno/split/2001/sale/a.csv',
          nightKey: '2026-09-02',
          kind: 'sale',
        },
      ],
      nightKey: '2026-09-02',
      kind: 'sale',
      previousFingerprint: previous,
    })
    expect(outcome.action).toBe('put')
    expect(store.puts[0]?.body).toContain('2001,s2')
  })

  it('treats a 40-day receivedAt as in-window and a 100-day receivedAt as out', () => {
    const now = new Date('2026-09-07T12:00:00Z')
    expect(receivedAtInListWindow(new Date('2026-07-29T02:10:00Z'), now)).toBe(true)
    expect(receivedAtInListWindow(new Date('2026-05-30T02:10:00Z'), now)).toBe(false)
  })

  it('keeps only the latest ok drop per night+kind so a repair does not duplicate rows', () => {
    const now = new Date('2026-09-07T12:00:00Z')
    const slices = includedSlicesFromOkDrops(
      [
        {
          id: 1,
          kind: 'sale',
          deliveryId: '2026_09_02_02_00_00',
          receivedAt: new Date('2026-09-02T02:10:00Z'),
          files: [
            {
              status: 'ok',
              kind: 'sale',
              sunoPracticeId: '1333',
              splitS3Key: 'cdr/suno/split/1333/sale/old.csv',
            },
          ],
        },
        {
          id: 2,
          kind: 'sale',
          deliveryId: '2026_09_02_03_00_00',
          receivedAt: new Date('2026-09-02T03:10:00Z'),
          files: [
            {
              status: 'ok',
              kind: 'sale',
              sunoPracticeId: '1333',
              splitS3Key: 'cdr/suno/split/1333/sale/new.csv',
            },
          ],
        },
      ],
      now,
      new Set(['1333']),
    )
    expect(slices.map((s) => s.splitS3Key)).toEqual(['cdr/suno/split/1333/sale/new.csv'])
  })

  it('fails a gone split key loud and does not Put outbound', async () => {
    const store = csvStore({}) as SunoSplitObjectStore & { puts: Array<{ key: string; body: string }> }
    const outcome = await publishNightKind({
      store,
      slices: [
        {
          sunoPracticeId: '1333',
          splitS3Key: 'cdr/suno/split/1333/sale/expired.csv',
          nightKey: '2026-09-02',
          kind: 'sale',
        },
      ],
      nightKey: '2026-09-02',
      kind: 'sale',
      previousFingerprint: null,
    })
    expect(outcome.action).toBe('failed')
    expect(outcome.reason).toMatch(/gone/)
    expect(store.puts).toHaveLength(0)
  })

  it('maps ENOENT to SageSplitGoneError so a local expired split is loud skip', async () => {
    const store = {
      async getObjectStreamByKey() {
        const err = new Error('ENOENT: no such file') as NodeJS.ErrnoException
        err.code = 'ENOENT'
        throw err
      },
    }
    await expect(
      concatPracticeSlices({
        store,
        splitKeys: ['cdr/suno/split/1333/sale/expired.csv'],
      }),
    ).rejects.toBeInstanceOf(SageSplitGoneError)
  })

  it('excludes a practice id claimed by two listed orgs from the publishable set', () => {
    const suno = EHR_SYSTEM_BY_KEY.get('suno')!.code
    const ids = publishablePracticeIdsFromListed(
      [
        { ehrSystem: suno, ehrPracticeId: '1333' },
        { ehrSystem: suno, ehrPracticeId: '1333' },
      ],
      new Map([['1333', 2]]),
    )
    expect(ids.has('1333')).toBe(false)
  })

  it('never includes an unlisted, unclaimed, or out-of-window practice file', () => {
    const now = new Date('2026-09-07T12:00:00Z')
    const slices = includedSlicesFromOkDrops(
      [
        {
          kind: 'sale',
          deliveryId: '2026_07_29_02_00_00',
          receivedAt: new Date('2026-07-29T02:10:00Z'),
          files: [
            {
              status: 'ok',
              kind: 'sale',
              sunoPracticeId: 'listed',
              splitS3Key: 'cdr/suno/split/listed/sale/a.csv',
            },
            {
              status: 'ok',
              kind: 'sale',
              sunoPracticeId: 'arrow-child-not-listed',
              splitS3Key: 'cdr/suno/split/arrow-child-not-listed/sale/a.csv',
            },
            {
              status: 'ok',
              kind: 'sale',
              sunoPracticeId: 'unclaimed',
              splitS3Key: 'cdr/suno/split/unclaimed/sale/a.csv',
            },
          ],
        },
        {
          kind: 'sale',
          deliveryId: '2026_05_30_02_00_00',
          receivedAt: new Date('2026-05-30T02:10:00Z'),
          files: [
            {
              status: 'ok',
              kind: 'sale',
              sunoPracticeId: 'listed',
              splitS3Key: 'cdr/suno/split/listed/sale/old.csv',
            },
          ],
        },
      ],
      now,
      new Set(['listed']),
    )
    expect(slices.map((s) => s.splitS3Key)).toEqual(['cdr/suno/split/listed/sale/a.csv'])
  })

  it('empty allowlist includes no slices, so the job Puts nothing', () => {
    const slices = includedSlicesFromOkDrops(
      [
        {
          kind: 'sale',
          deliveryId: '2026_09_02_02_00_00',
          receivedAt: new Date('2026-09-02T02:10:00Z'),
          files: [
            {
              status: 'ok',
              kind: 'sale',
              sunoPracticeId: '1333',
              splitS3Key: 'cdr/suno/split/1333/sale/a.csv',
            },
          ],
        },
      ],
      new Date('2026-09-07T12:00:00Z'),
      new Set(),
    )
    expect(slices).toEqual([])
  })

  it('groups slices per night and kind so a missing kind is omit', () => {
    const grouped = groupSlices([
      {
        sunoPracticeId: '1333',
        splitS3Key: 'cdr/suno/split/1333/sale/a.csv',
        nightKey: '2026-09-02',
        kind: 'sale',
      },
    ])
    expect(grouped.get('2026-09-02')?.get('sale')).toHaveLength(1)
    expect(grouped.get('2026-09-02')?.get('line_item')).toBeUndefined()
  })
})
