import { Readable } from 'node:stream'
import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import type { DataSource } from 'typeorm'
import {
  EHR_SYSTEM_BY_KEY,
  SAGE_OUTBOUND_INPUT_PREFIX,
  SAGE_OUTBOUND_PREFIX,
  SUNO_ARCHIVE_PREFIX,
  sageOutboundS3Key,
} from '@quiver/types'
import { CdrInboundDrop } from '../../../../entities/CdrInboundDrop'
import { Org } from '../../../../entities/Org'
import { SageExportAllowlistEntry } from '../../../../entities/SageExportAllowlistEntry'
import { SageExportPublish } from '../../../../entities/SageExportPublish'
import {
  assertSageOutboundPut,
  assertSplitGetKey,
  concatPracticeSlices,
  SageHeaderMismatchError,
  SageSplitGoneError,
} from '../sagePublishConcat'
import {
  includedSlicesFromOkDrops,
  publishablePracticeIdsFromListed,
  receivedAtInListWindow,
  sagePublishFingerprint,
  sourceSetFingerprint,
  type OkDropForPublish,
} from '../sagePublishInclusion'
import { groupSlices, publishNightKind, runSagePublishJob } from '../sagePublishJob'
import type { SunoSplitObjectStore } from '../../sunoSplit/sunoSplitPorts'

type TrackedStore = SunoSplitObjectStore & {
  puts: Array<{ key: string; body: string }>
  gets: string[]
  getClaims: Array<{ key: string; claimedPracticeId: string }>
}

function csvStore(files: Record<string, string>): TrackedStore {
  const puts: Array<{ key: string; body: string }> = []
  const gets: string[] = []
  const getClaims: Array<{ key: string; claimedPracticeId: string }> = []
  return {
    async getObjectStreamByKey(key: string, claimedPracticeId: string) {
      gets.push(key)
      getClaims.push({ key, claimedPracticeId })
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
    gets,
    getClaims,
  } as unknown as TrackedStore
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
      slices: [
        { splitS3Key: 'cdr/suno/split/1333/sale/a.csv', sunoPracticeId: '1333' },
        { splitS3Key: 'cdr/suno/split/2001/sale/a.csv', sunoPracticeId: '2001' },
      ],
    })
    const text = await readFile(result.tempPath, 'utf8')
    expect(text).toBe('practice_id,sale_id\n1333,s1\n2001,s2\n')
    expect(result.rowCount).toBe(2)
    expect(text).not.toContain('cdr/suno/archive')
    expect(store.getClaims).toEqual([
      { key: 'cdr/suno/split/1333/sale/a.csv', claimedPracticeId: '1333' },
      { key: 'cdr/suno/split/2001/sale/a.csv', claimedPracticeId: '2001' },
    ])
  })

  it('throws practice mismatch when the claim is not parsed from the key', async () => {
    const store = csvStore({
      'cdr/suno/split/1333/sale/a.csv': sale1333,
    })
    await expect(
      concatPracticeSlices({
        store,
        slices: [{ splitS3Key: 'cdr/suno/split/1333/sale/a.csv', sunoPracticeId: '2001' }],
      }),
    ).rejects.toThrow('practice mismatch')
    expect(store.gets).toEqual([])
    expect(store.getClaims).toEqual([])
  })

  it('fails loud on header mismatch and does not emit a mixed file', async () => {
    const store = csvStore({
      'cdr/suno/split/1333/sale/a.csv': sale1333,
      'cdr/suno/split/2001/sale/a.csv': saleMismatch,
    })
    await expect(
      concatPracticeSlices({
        store,
        slices: [
          { splitS3Key: 'cdr/suno/split/1333/sale/a.csv', sunoPracticeId: '1333' },
          { splitS3Key: 'cdr/suno/split/2001/sale/a.csv', sunoPracticeId: '2001' },
        ],
      }),
    ).rejects.toBeInstanceOf(SageHeaderMismatchError)
  })

  it('refuses to Get archive or inbound keys', () => {
    expect(() => assertSplitGetKey(`${SUNO_ARCHIVE_PREFIX}sale.csv/v1`, '1333')).toThrow('archive')
    expect(() => assertSplitGetKey('partners/suno/inbound/sale.csv', '1333')).toThrow(
      'split-prefix',
    )
  })

  it('accepts a Put under input/ and rejects the Sage root, sibling folders, and other prefixes', () => {
    const file = 'sale_report_09_02_2026_02_00_00.csv'
    expect(() => assertSageOutboundPut(`${SAGE_OUTBOUND_INPUT_PREFIX}${file}`)).not.toThrow()
    for (const key of [
      `${SAGE_OUTBOUND_PREFIX}${file}`,
      `${SAGE_OUTBOUND_PREFIX}processing/${file}`,
      `${SAGE_OUTBOUND_PREFIX}error/${file}`,
      `${SAGE_OUTBOUND_PREFIX}output/${file}`,
      `partners/suno/inbound/${file}`,
    ]) {
      expect(() => assertSageOutboundPut(key)).toThrow(/input-prefix only/)
    }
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
    expect(sale.outboundKey).toContain(
      `${SAGE_OUTBOUND_INPUT_PREFIX}sale_report_09_02_2026_02_00_00.csv`,
    )
    expect(sale.outboundKey).not.toBe(`${SAGE_OUTBOUND_PREFIX}sale_report_09_02_2026_02_00_00.csv`)
    expect(line.action).toBe('skipped_empty')
    expect(store.puts).toHaveLength(1)
  })

  it('Puts under input/ when the store has no input marker and does not read Sage outbound', async () => {
    const store = csvStore({
      'cdr/suno/split/1333/sale/a.csv': sale1333,
    })
    const outcome = await publishNightKind({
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
    expect(outcome.action).toBe('put')
    expect(store.puts.map((p) => p.key)).toEqual([
      `${SAGE_OUTBOUND_INPUT_PREFIX}sale_report_09_02_2026_02_00_00.csv`,
    ])
    expect(store.gets.filter((key) => key.startsWith(SAGE_OUTBOUND_PREFIX))).toEqual([])
  })

  it('skips Put when the source-set fingerprint matches the last success', async () => {
    const key = 'cdr/suno/split/1333/sale/a.csv'
    const store = csvStore({ [key]: sale1333 }) as SunoSplitObjectStore & {
      puts: Array<{ key: string; body: string }>
    }
    const fp = sourceSetFingerprint([key])
    const outcome = await publishNightKind({
      store,
      slices: [{ sunoPracticeId: '1333', splitS3Key: key, nightKey: '2026-09-02', kind: 'sale' }],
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
    const store = csvStore({}) as SunoSplitObjectStore & {
      puts: Array<{ key: string; body: string }>
    }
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
        slices: [{ splitS3Key: 'cdr/suno/split/1333/sale/expired.csv', sunoPracticeId: '1333' }],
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

  it('groups slices per night and kind so a missing kind is skip', () => {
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

  it('hashes header+terminator for an empty slice set and never sha256 of empty keys', () => {
    const emptyKeys = sourceSetFingerprint([])
    const headerOnly = sagePublishFingerprint({
      splitKeys: [],
      headerLine: header,
      headerNewline: '\r\n',
    })
    expect(headerOnly).not.toBeNull()
    expect(headerOnly).not.toBe(emptyKeys)
    expect(
      sagePublishFingerprint({
        splitKeys: ['cdr/suno/split/1333/sale/a.csv'],
        headerLine: header,
        headerNewline: '\r\n',
      }),
    ).toBe(sourceSetFingerprint(['cdr/suno/split/1333/sale/a.csv']))
    expect(
      sagePublishFingerprint({ splitKeys: [], headerLine: null, headerNewline: '\n' }),
    ).toBeNull()
  })

  it('Puts a header-only receipt without Get when slices are empty and the header is stored', async () => {
    const store = csvStore({
      'cdr/suno/split/9999/sale/ba.csv': `${header}\n9999,secret\n`,
    })
    const outcome = await publishNightKind({
      store,
      slices: [],
      nightKey: '2026-09-08',
      kind: 'sale',
      previousFingerprint: null,
      headerLine: header,
      headerNewline: '\r\n',
    })
    expect(outcome.action).toBe('put')
    expect(outcome.rowCount).toBe(0)
    expect(store.puts).toEqual([
      {
        key: sageOutboundS3Key({ kind: 'sale', nightKey: '2026-09-08' }),
        body: `${header}\r\n`,
      },
    ])
    expect(store.gets).toEqual([])
  })

  it('skips a header-only night when header_line is still NULL (legacy ok drop)', async () => {
    const store = csvStore({})
    const outcome = await publishNightKind({
      store,
      slices: [],
      nightKey: '2026-09-08',
      kind: 'refund',
      previousFingerprint: null,
      headerLine: null,
      headerNewline: null,
    })
    expect(outcome.action).toBe('skipped_empty')
    expect(store.puts).toHaveLength(0)
  })

  it('overwrites a header-only receipt when allowlisted slices arrive later', async () => {
    const store = csvStore({
      'cdr/suno/split/1333/sale/a.csv': sale1333,
    })
    const previous = sagePublishFingerprint({
      splitKeys: [],
      headerLine: header,
      headerNewline: '\n',
    })
    const outcome = await publishNightKind({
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
      previousFingerprint: previous,
      headerLine: header,
      headerNewline: '\n',
    })
    expect(outcome.action).toBe('put')
    expect(store.puts[0]?.body).toContain('1333,s1')
  })
})

const sunoCode = EHR_SYSTEM_BY_KEY.get('suno')!.code

function jobDataSource(opts: {
  allowlistOrgIds: number[]
  orgs: Array<{ id: number; ehrSystem: number | null; ehrPracticeId: string | null }>
  drops: OkDropForPublish[]
  lastFingerprint?: string | null
  saves: unknown[]
}): DataSource {
  return {
    getRepository(entity: unknown) {
      const name =
        typeof entity === 'function'
          ? entity.name
          : entity != null && typeof entity === 'object' && 'name' in entity
            ? String((entity as { name: unknown }).name)
            : String(entity)
      if (name === SageExportAllowlistEntry.name) {
        return {
          find: async () => opts.allowlistOrgIds.map((orgId) => ({ orgId, deletedAt: null })),
        }
      }
      if (name === Org.name) {
        return {
          find: async (q?: { where?: unknown }) => {
            const where = q?.where
            if (Array.isArray(where)) {
              const ids = where.map((w: { id: number }) => w.id)
              return opts.orgs.filter((o) => ids.includes(o.id))
            }
            if (where != null && typeof where === 'object' && 'ehrSystem' in where) {
              return opts.orgs.filter(
                (o) => o.ehrSystem === (where as { ehrSystem: number }).ehrSystem,
              )
            }
            return opts.orgs
          },
        }
      }
      if (name === CdrInboundDrop.name) {
        return {
          find: async () => opts.drops,
        }
      }
      if (name === SageExportPublish.name) {
        return {
          findOne: async () =>
            opts.lastFingerprint != null ? { sourceFingerprint: opts.lastFingerprint } : null,
          create: (row: unknown) => row,
          save: async (row: unknown) => {
            opts.saves.push(row)
            return row
          },
        }
      }
      throw new Error(`unexpected repo ${name}`)
    },
  } as unknown as DataSource
}

describe('runSagePublishJob', () => {
  const now = new Date('2026-09-08T12:00:00Z')
  const headerOnlySale: OkDropForPublish = {
    id: 8,
    kind: 'sale',
    deliveryId: '2026_09_08_04_01_50',
    receivedAt: new Date('2026-09-08T04:02:00Z'),
    headerLine: header,
    headerNewline: '\r\n',
    files: [
      {
        status: 'ok',
        kind: 'sale',
        sunoPracticeId: '9999',
        splitS3Key: 'cdr/suno/split/9999/sale/ba.csv',
      },
    ],
  }

  it('Puts a header-only sale night with zero included slices when the allowlist is non-empty', async () => {
    const store = csvStore({
      'cdr/suno/split/9999/sale/ba.csv': `${header}\n9999,secret\n`,
    })
    const saves: unknown[] = []
    const result = await runSagePublishJob({
      dataSource: jobDataSource({
        allowlistOrgIds: [1],
        orgs: [{ id: 1, ehrSystem: sunoCode, ehrPracticeId: '1333' }],
        drops: [headerOnlySale],
        saves,
      }),
      store,
      now,
    })
    const sale = result.outcomes.find((o) => o.kind === 'sale')
    expect(sale?.action).toBe('put')
    expect(store.puts).toHaveLength(1)
    expect(store.puts[0]?.body).toBe(`${header}\r\n`)
    expect(store.gets).toEqual([])
    expect(store.gets).not.toContain('cdr/suno/split/9999/sale/ba.csv')
    expect(saves).toHaveLength(1)
  })

  it('Puts nothing when the allowlist is empty even with ok header-only drops', async () => {
    const store = csvStore({})
    const result = await runSagePublishJob({
      dataSource: jobDataSource({
        allowlistOrgIds: [],
        orgs: [{ id: 1, ehrSystem: sunoCode, ehrPracticeId: '1333' }],
        drops: [headerOnlySale],
        saves: [],
      }),
      store,
      now,
    })
    expect(result.outcomes).toEqual([])
    expect(store.puts).toHaveLength(0)
  })

  it('does not Put line_item when that kind has no ok drop', async () => {
    const store = csvStore({})
    const result = await runSagePublishJob({
      dataSource: jobDataSource({
        allowlistOrgIds: [1],
        orgs: [{ id: 1, ehrSystem: sunoCode, ehrPracticeId: '1333' }],
        drops: [headerOnlySale],
        saves: [],
      }),
      store,
      now,
    })
    const line = result.outcomes.find((o) => o.kind === 'line_item')
    expect(line?.action).toBe('skipped_empty')
    expect(store.puts.every((p) => !p.key.includes('line_item'))).toBe(true)
  })

  it('still concatenates a sale night that has allowlisted slices', async () => {
    const store = csvStore({
      'cdr/suno/split/1333/sale/a.csv': sale1333,
    })
    const result = await runSagePublishJob({
      dataSource: jobDataSource({
        allowlistOrgIds: [1],
        orgs: [{ id: 1, ehrSystem: sunoCode, ehrPracticeId: '1333' }],
        drops: [
          {
            id: 2,
            kind: 'sale',
            deliveryId: '2026_09_02_02_00_00',
            receivedAt: new Date('2026-09-02T02:10:00Z'),
            headerLine: header,
            headerNewline: '\n',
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
        saves: [],
      }),
      store,
      now,
    })
    const sale = result.outcomes.find((o) => o.kind === 'sale')
    expect(sale?.action).toBe('put')
    expect(store.puts[0]?.body).toBe(sale1333)
    expect(store.gets).toEqual(['cdr/suno/split/1333/sale/a.csv'])
  })
})
