import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { GetCallerIdentityCommand, STSClient } from '@aws-sdk/client-sts'
import { mockClient } from 'aws-sdk-client-mock'
import { beforeEach, describe, expect, it } from 'vitest'
import type { AuditSink } from '../audit/auditRecord.js'
import { fetchPack, fetchS3Client, type FetchDeps } from './fetchPack.js'

const RUN_ID = '20261028-abcd1234'
const PACK = Buffer.from('-- synthetic pack bytes\nCREATE TABLE t (id INT);\n')
const SHA = createHash('sha256').update(PACK).digest('hex')
const PURPOSE = 'QA walk of the audiology report'

const s3 = mockClient(S3Client)
const sts = mockClient(STSClient)

interface Line {
  stream: string
  line: Record<string, unknown>
}

/** What GetObject returns: a readable stream with the SDK's byte-array helper. */
function body(bytes: Buffer) {
  return Object.assign(Readable.from([bytes]), {
    transformToByteArray: async () => new Uint8Array(bytes),
  }) as never
}

function manifest(over: Record<string, unknown> = {}): Buffer {
  return Buffer.from(JSON.stringify({ run_id: RUN_ID, source: 'prod-clone', sha256: SHA, ...over }))
}

interface Harness {
  deps: FetchDeps
  lines: Line[]
  outDir: string
  order: string[]
}

function harness(options: { failRecord?: boolean; failOutcome?: boolean } = {}): Harness {
  const lines: Line[] = []
  const order: string[] = []
  const audit: AuditSink = {
    write: async (stream, line) => {
      order.push(`audit:${String(line.event)}`)
      if (options.failRecord && line.event === 'fetch.purpose') throw new Error('denied')
      if (options.failOutcome && line.event === 'fetch.outcome') throw new Error('denied')
      lines.push({ stream, line })
    },
  }
  const outDir = join(mkdtempSync(join(tmpdir(), 'sanitize-fetch-')), 'out')
  return {
    deps: {
      s3: new S3Client({}),
      sts: new STSClient({}),
      audit,
      bucket: 'packs-bucket',
      now: () => Date.UTC(2026, 9, 29, 12, 0, 0),
    },
    lines,
    outDir,
    order,
  }
}

function serve(options: { manifestBytes?: Buffer; packBytes?: Buffer; order?: string[] } = {}) {
  s3.on(GetObjectCommand).callsFake((input: { Key: string }) => {
    options.order?.push(`get:${input.Key.endsWith('manifest.json') ? 'manifest' : 'pack'}`)
    if (input.Key.endsWith('.manifest.json')) {
      return Promise.resolve({ Body: body(options.manifestBytes ?? manifest()) })
    }
    return Promise.resolve({ Body: body(options.packBytes ?? PACK) })
  })
}

function files(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir).sort() : []
}

beforeEach(() => {
  s3.reset()
  sts.reset()
  sts
    .on(GetCallerIdentityCommand)
    .resolves({ Arn: 'arn:aws:sts::1:assumed-role/sanitize-operator/s1' })
})

describe('fetch (QVR-121 B3, BH121-1/3/9)', () => {
  it('records the purpose, then downloads both files at 0600 in a 0700 directory', async () => {
    const h = harness()
    serve({ order: h.order })
    const result = await fetchPack(h.deps, { runId: RUN_ID, purpose: PURPOSE, outDir: h.outDir })
    expect(result.sha256).toBe(SHA)
    expect(readFileSync(result.packPath)).toEqual(PACK)
    expect(JSON.parse(readFileSync(result.manifestPath, 'utf8'))).toMatchObject({
      source: 'prod-clone',
    })
    expect(statSync(result.packPath).mode & 0o777).toBe(0o600)
    expect(statSync(result.manifestPath).mode & 0o777).toBe(0o600)
    expect(statSync(h.outDir).mode & 0o777).toBe(0o700)
    expect(files(h.outDir)).toEqual([`${RUN_ID}.manifest.json`, `${RUN_ID}.sql.gz`])
    expect(h.order).toEqual([
      'audit:fetch.purpose',
      'get:manifest',
      'get:pack',
      'audit:fetch.outcome',
    ])
    expect(h.lines[0]).toMatchObject({
      stream: `fetch/${RUN_ID}/${Math.floor(Date.UTC(2026, 9, 29, 12) / 1000)}`,
      line: {
        event: 'fetch.purpose',
        operator_arn: 'arn:aws:sts::1:assumed-role/sanitize-operator/s1',
        purpose: PURPOSE,
        at: '2026-10-29T12:00:00.000Z',
      },
    })
    expect(h.lines[1]?.line).toMatchObject({ outcome: 'downloaded', pack_sha256: SHA })
  })

  it('reads no object when the purpose record cannot be written', async () => {
    const h = harness({ failRecord: true })
    serve({ order: h.order })
    await expect(
      fetchPack(h.deps, { runId: RUN_ID, purpose: PURPOSE, outDir: h.outDir }),
    ).rejects.toThrow('denied')
    expect(h.order).toEqual(['audit:fetch.purpose'])
    expect(files(h.outDir)).toEqual([])
  })

  it('leaves no file and records a failure when the hash does not match', async () => {
    const h = harness()
    serve({ packBytes: Buffer.from('tampered') })
    await expect(
      fetchPack(h.deps, { runId: RUN_ID, purpose: PURPOSE, outDir: h.outDir }),
    ).rejects.toThrow('does not match')
    expect(files(h.outDir)).toEqual([])
    expect(h.lines.map((entry) => entry.line.event)).toEqual(['fetch.purpose', 'fetch.outcome'])
    expect(h.lines[1]?.line).toMatchObject({ outcome: 'failed', pack_sha256: null })
    expect(String(h.lines[1]?.line.reason)).toContain('does not match the manifest')
  })

  it('leaves no file when the download breaks part way', async () => {
    const h = harness()
    s3.on(GetObjectCommand).callsFake((input: { Key: string }) => {
      if (input.Key.endsWith('.manifest.json')) return Promise.resolve({ Body: body(manifest()) })
      const broken = new Readable({
        read() {
          this.push(Buffer.from('partial'))
          this.destroy(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }))
        },
      })
      return Promise.resolve({ Body: broken })
    })
    await expect(
      fetchPack(h.deps, { runId: RUN_ID, purpose: PURPOSE, outDir: h.outDir }),
    ).rejects.toThrow('socket hang up')
    expect(files(h.outDir)).toEqual([])
    expect(h.lines[1]?.line).toMatchObject({ outcome: 'failed', reason: 'ECONNRESET' })
  })

  it('still fails the fetch, not the audit, when the outcome line cannot be written', async () => {
    const h = harness({ failOutcome: true })
    serve({ packBytes: Buffer.from('tampered') })
    await expect(
      fetchPack(h.deps, { runId: RUN_ID, purpose: PURPOSE, outDir: h.outDir }),
    ).rejects.toThrow('does not match')
  })

  it('names a non-error failure by its error name', async () => {
    const h = harness()
    s3.on(GetObjectCommand).callsFake((input: { Key: string }) =>
      input.Key.endsWith('.manifest.json')
        ? Promise.resolve({ Body: body(manifest()) })
        : Promise.resolve({ Body: undefined }),
    )
    await expect(
      fetchPack(h.deps, { runId: RUN_ID, purpose: PURPOSE, outDir: h.outDir }),
    ).rejects.toThrow('fetch pack has no body')
    expect(h.lines[1]?.line).toMatchObject({ reason: 'fetch pack has no body' })
  })

  it.each([`${RUN_ID}.sql.gz`, `${RUN_ID}.manifest.json`])(
    'refuses to overwrite %s, before reading or recording anything',
    async (name) => {
      const h = harness()
      mkdirSync(h.outDir, { recursive: true })
      writeFileSync(join(h.outDir, name), 'keep me')
      serve({ order: h.order })
      await expect(
        fetchPack(h.deps, { runId: RUN_ID, purpose: PURPOSE, outDir: h.outDir }),
      ).rejects.toThrow('overwrite')
      expect(h.order).toEqual([])
      expect(readFileSync(join(h.outDir, name), 'utf8')).toBe('keep me')
    },
  )

  it.each([
    ['local', { source: 'local' }, 'local pack'],
    ['unlabelled', { source: undefined }, 'unlabelled pack'],
  ])(
    'records the purpose, then refuses a %s pack without a pack download',
    async (_label, over, message) => {
      const h = harness()
      serve({ manifestBytes: manifest(over), order: h.order })
      await expect(
        fetchPack(h.deps, { runId: RUN_ID, purpose: PURPOSE, outDir: h.outDir }),
      ).rejects.toThrow(message)
      expect(h.order).toEqual(['audit:fetch.purpose', 'get:manifest', 'audit:fetch.outcome'])
      expect(h.lines[1]?.line).toMatchObject({ outcome: 'refused', pack_sha256: null })
      expect(String(h.lines[1]?.line.reason)).toContain(message)
      expect(files(h.outDir)).toEqual([])
    },
  )

  it('refuses a manifest for another run or without a pack hash, and records it as refused', async () => {
    for (const [over, message] of [
      [{ run_id: '20261028-00000000' }, 'different run'],
      [{ sha256: 'nope' }, 'no pack hash'],
    ] as const) {
      const h = harness()
      s3.reset()
      serve({ manifestBytes: manifest(over) })
      await expect(
        fetchPack(h.deps, { runId: RUN_ID, purpose: PURPOSE, outDir: h.outDir }),
      ).rejects.toThrow(message)
      expect(h.lines.map((entry) => entry.line.event)).toEqual(['fetch.purpose', 'fetch.outcome'])
      expect(h.lines[1]?.line).toMatchObject({ outcome: 'refused' })
    }
  })

  it('tightens an existing output directory to 0700', async () => {
    const h = harness()
    mkdirSync(h.outDir, { recursive: true, mode: 0o755 })
    chmodSync(h.outDir, 0o755)
    serve()
    await fetchPack(h.deps, { runId: RUN_ID, purpose: PURPOSE, outDir: h.outDir })
    expect(statSync(h.outDir).mode & 0o777).toBe(0o700)
  })

  it('refuses a bad run id and a bad purpose before touching the disk or the bucket', async () => {
    const h = harness()
    serve({ order: h.order })
    await expect(
      fetchPack(h.deps, { runId: '../x', purpose: PURPOSE, outDir: h.outDir }),
    ).rejects.toThrow('run id')
    await expect(
      fetchPack(h.deps, { runId: RUN_ID, purpose: 'mail me at a@b.co', outDir: h.outDir }),
    ).rejects.toThrow('email')
    expect(existsSync(h.outDir)).toBe(false)
    expect(h.order).toEqual([])
  })

  it('refuses a manifest or caller it cannot read', async () => {
    const h = harness()
    s3.on(GetObjectCommand).resolves({ Body: undefined })
    await expect(
      fetchPack(h.deps, { runId: RUN_ID, purpose: PURPOSE, outDir: h.outDir }),
    ).rejects.toThrow('manifest has no body')
    expect(h.lines[1]?.line).toMatchObject({ outcome: 'failed' })
    s3.reset()
    serve()
    sts.reset()
    sts.on(GetCallerIdentityCommand).resolves({})
    await expect(
      fetchPack(h.deps, { runId: RUN_ID, purpose: PURPOSE, outDir: h.outDir }),
    ).rejects.toThrow('name the caller')
    expect(h.lines).toHaveLength(2)
  })

  it('stamps reads with a per-run user agent', () => {
    const client = fetchS3Client(RUN_ID)
    expect(JSON.stringify(client.config.customUserAgent)).toContain(
      `quiver-sanitize-fetch/${RUN_ID}`,
    )
  })
})
