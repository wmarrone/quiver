import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import {
  SAGE_OUTBOUND_PREFIX,
  SUNO_ARCHIVE_PREFIX,
  SUNO_INBOUND_PREFIX,
  SUNO_SPLIT_PREFIX,
  archiveInboundS3Key,
} from '@quiver/types'
import { createSunoSplitFsStore, fsObjectVersionId, resolveFileRelayObjectPath } from '../sunoSplitFs'

const PATIENT = 'practice_id,patient_id\n1333,9\n'

async function drain(body: Readable): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const chunk of body) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  return Buffer.concat(chunks)
}

describe('createSunoSplitFsStore', () => {
  const roots: string[] = []

  afterEach(async () => {
    await Promise.all(roots.map((dir) => rm(dir, { recursive: true, force: true })))
    roots.length = 0
  })

  async function tempRoot(): Promise<string> {
    const dir = await mkdtemp(path.join(tmpdir(), 'suno-relay-'))
    roots.push(dir)
    return dir
  }

  it('lists a nested inbound key with a space and a flat inbound key', async () => {
    const root = await tempRoot()
    const nestedKey = `${SUNO_INBOUND_PREFIX}uploads/line item/line item_report_09_04_2026_04_02_30.csv`
    const flatKey = `${SUNO_INBOUND_PREFIX}patient_report_09_04_2026_04_02_39.csv`
    await mkdir(path.dirname(path.join(root, nestedKey)), { recursive: true })
    await writeFile(path.join(root, nestedKey), PATIENT)
    await mkdir(path.dirname(path.join(root, flatKey)), { recursive: true })
    await writeFile(path.join(root, flatKey), PATIENT)
    await writeFile(path.join(root, `${SUNO_INBOUND_PREFIX}keep.txt`), 'nope')

    const store = createSunoSplitFsStore({ root })
    const listed = await store.listInboundCsvs()
    const keys = listed.map((o) => o.key).sort()
    expect(keys).toEqual([flatKey, nestedKey].sort())
    expect(listed.every((o) => o.versionId.includes('-'))).toBe(true)
  })

  it('puts Sage outbound through the store and does not list it as inbound', async () => {
    const root = await tempRoot()
    const store = createSunoSplitFsStore({ root })
    const outbound = `${SAGE_OUTBOUND_PREFIX}keep.txt`
    await store.putObject(outbound, Readable.from('keep'), 4)
    expect(await store.listInboundCsvs()).toEqual([])
    const st = await stat(path.join(root, outbound))
    expect(st.size).toBe(4)
  })

  it('Get throws on version mismatch and reads matching version', async () => {
    const root = await tempRoot()
    const key = `${SUNO_INBOUND_PREFIX}patient_report_09_04_2026_04_02_39.csv`
    const abs = path.join(root, key)
    await mkdir(path.dirname(abs), { recursive: true })
    await writeFile(abs, PATIENT)
    const store = createSunoSplitFsStore({ root })
    const [meta] = await store.listInboundCsvs()
    await expect(store.getObjectStream(key, '0-0')).rejects.toThrow('version mismatch')
    const got = await store.getObjectStream(key, meta!.versionId)
    expect(got.contentLength).toBe(Buffer.byteLength(PATIENT))
    expect((await drain(got.body)).toString()).toBe(PATIENT)
  })

  it('puts a split object using POSIX keys and refuses inbound Put', async () => {
    const root = await tempRoot()
    const store = createSunoSplitFsStore({ root })
    const splitKey = `${SUNO_SPLIT_PREFIX}1333/patient/09_04_2026_04_02_39_v1.csv`
    const body = Readable.from(PATIENT)
    await store.putObject(splitKey, body, Buffer.byteLength(PATIENT))
    const listed = await store.listInboundCsvs()
    expect(listed).toEqual([])
    const written = await stat(path.join(root, splitKey))
    const got = await store.getObjectStream(splitKey, fsObjectVersionId(written.mtimeMs, written.size))
    expect((await drain(got.body)).toString()).toBe(PATIENT)

    await expect(
      store.putObject(`${SUNO_INBOUND_PREFIX}patient_report_09_04_2026_04_02_39.csv`, Readable.from(PATIENT), 1),
    ).rejects.toThrow('refuse Put to inbound')
  })

  it('archives an inbound file when the version still matches and skips unlink after overwrite', async () => {
    const root = await tempRoot()
    const key = `${SUNO_INBOUND_PREFIX}patient_report_09_04_2026_04_02_39.csv`
    const abs = path.join(root, key)
    await mkdir(path.dirname(abs), { recursive: true })
    await writeFile(abs, PATIENT)
    const store = createSunoSplitFsStore({ root })
    const [meta] = await store.listInboundCsvs()
    await store.archiveInboundObject(key, meta!.versionId)
    expect(await store.listInboundCsvs()).toEqual([])
    const dest = path.join(root, archiveInboundS3Key({ sourceKey: key, versionId: meta!.versionId }))
    expect((await stat(dest)).size).toBe(Buffer.byteLength(PATIENT))

    await writeFile(abs, `${PATIENT}extra`)
    const newer = await stat(abs)
    const newerVersion = fsObjectVersionId(newer.mtimeMs, newer.size)
    expect(newerVersion).not.toBe(meta!.versionId)
    await store.archiveInboundObject(key, meta!.versionId)
    expect((await stat(abs)).size).toBe(newer.size)
    expect(await store.listInboundCsvs()).toHaveLength(1)
  })

  it('treats a missing inbound source as archive success', async () => {
    const root = await tempRoot()
    const store = createSunoSplitFsStore({ root })
    await expect(
      store.archiveInboundObject(`${SUNO_INBOUND_PREFIX}gone.csv`, '1-1'),
    ).resolves.toBeUndefined()
    await expect(
      store.archiveInboundObject(`${SUNO_ARCHIVE_PREFIX}gone.csv/v1`, 'v1'),
    ).rejects.toThrow('not inbound')
  })

  it('rejects a relative root and a key that escapes the root', async () => {
    expect(() => createSunoSplitFsStore({ root: 'relative/path' })).toThrow('absolute')
    const root = await tempRoot()
    expect(() => resolveFileRelayObjectPath(root, '../escape.csv')).toThrow('invalid object key')
    expect(fsObjectVersionId(1.4, 10)).toBe('1-10')
  })
})
