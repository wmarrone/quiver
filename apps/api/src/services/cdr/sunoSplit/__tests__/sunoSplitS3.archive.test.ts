import { Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import type { S3Client } from '@aws-sdk/client-s3'
import { archiveInboundS3Key, SUNO_INBOUND_PREFIX, SUNO_SPLIT_PREFIX } from '@quiver/types'
import { createSunoSplitS3Store, isGoneS3Error } from '../sunoSplitS3'

type Sent = { name: string; input: Record<string, unknown> }

type VersionedKey = {
  versions: string[]
  current: string | null
}

function gone(name: 'NoSuchKey' | 'NoSuchVersion' | 'NotFound'): Error {
  return Object.assign(new Error(name), {
    name,
    $metadata: { httpStatusCode: 404 },
  })
}

function versionedS3(initial: Map<string, VersionedKey>): {
  store: ReturnType<typeof createSunoSplitS3Store>
  sent: Sent[]
  keys: Map<string, VersionedKey>
} {
  const keys = initial
  const sent: Sent[] = []
  const send = async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
    const name = command.constructor.name
    const input = command.input
    sent.push({ name, input })
    if (name === 'ListObjectsV2Command') {
      const prefix = String(input.Prefix ?? '')
      const contents = [...keys.entries()]
        .filter(([key, entry]) => entry.current != null && key.startsWith(prefix))
        .map(([Key]) => ({ Key }))
      return { Contents: contents, IsTruncated: false }
    }
    if (name === 'HeadObjectCommand') {
      const entry = keys.get(String(input.Key))
      if (entry == null || entry.current == null) throw gone('NotFound')
      return {
        VersionId: entry.current,
        LastModified: new Date('2026-09-02T02:05:00Z'),
        ContentLength: 10,
      }
    }
    if (name === 'CopyObjectCommand') {
      if (input.ServerSideEncryption === 'AES256') {
        throw new Error('must inherit bucket SSE-KMS; do not set SSE-S3')
      }
      const copySource = String(input.CopySource)
      const [pathPart, query = ''] = copySource.split('?')
      const sourceVersion = new URLSearchParams(query).get('versionId') ?? ''
      const sourceKey = pathPart!
        .split('/')
        .slice(1)
        .map((part) => decodeURIComponent(part))
        .join('/')
      const source = keys.get(sourceKey)
      if (source == null || !source.versions.includes(sourceVersion)) throw gone('NoSuchVersion')
      keys.set(String(input.Key), { versions: [sourceVersion], current: sourceVersion })
      return {}
    }
    if (name === 'DeleteObjectCommand') {
      const key = String(input.Key)
      const entry = keys.get(key)
      if (entry == null) throw gone('NoSuchKey')
      const versionId = input.VersionId
      if (versionId == null || String(versionId).length === 0) {
        entry.current = null
        return {}
      }
      const vid = String(versionId)
      entry.versions = entry.versions.filter((v) => v !== vid)
      if (entry.current === vid) {
        entry.current = entry.versions.at(-1) ?? null
      }
      return {}
    }
    if (name === 'GetObjectCommand') {
      return { Body: Readable.from('x'), ContentLength: 1 }
    }
    if (name === 'PutObjectCommand') {
      return {}
    }
    throw new Error(`unexpected command ${name}`)
  }
  const store = createSunoSplitS3Store({
    s3: { send } as unknown as S3Client,
    bucket: 'relay',
  })
  return { store, sent, keys }
}

describe('createSunoSplitS3Store archiveInboundObject', () => {
  const key = `${SUNO_INBOUND_PREFIX}uploads/patient/patient_report_09_04_2026_04_02_39.csv`
  const processed = 'processed-v'
  const previous = 'previous-v'

  it('delete-markers current so a previous version does not become listed', async () => {
    const { store, sent, keys } = versionedS3(
      new Map([[key, { versions: [previous, processed], current: processed }]]),
    )
    await store.archiveInboundObject(key, processed)
    const dest = archiveInboundS3Key({ sourceKey: key, versionId: processed })
    expect(keys.get(dest)?.current).toBe(processed)
    expect(keys.get(key)?.current).toBeNull()
    expect(keys.get(key)?.versions).toEqual([previous, processed])
    const copies = sent.filter((s) => s.name === 'CopyObjectCommand')
    expect(String(copies[0]!.input.CopySource)).toContain(`?versionId=${processed}`)
    expect(copies[0]!.input).not.toHaveProperty('CopySourceVersionId')
    const deletes = sent.filter((s) => s.name === 'DeleteObjectCommand')
    expect(deletes).toHaveLength(1)
    expect(deletes[0]!.input.VersionId).toBeUndefined()

    const listed = await store.listInboundCsvs()
    expect(listed).toEqual([])
  })

  it('version-deletes only the processed object when a newer current won', async () => {
    const newer = 'newer-v'
    const { store, sent, keys } = versionedS3(
      new Map([[key, { versions: [processed, newer], current: newer }]]),
    )
    await store.archiveInboundObject(key, processed)
    expect(keys.get(key)?.current).toBe(newer)
    expect(keys.get(key)?.versions).toEqual([newer])
    const deletes = sent.filter((s) => s.name === 'DeleteObjectCommand')
    expect(deletes).toHaveLength(1)
    expect(deletes[0]!.input.VersionId).toBe(processed)

    const listed = await store.listInboundCsvs()
    expect(listed.map((o) => o.versionId)).toEqual([newer])
  })

  it('treats a gone source after copy or on heal as success', async () => {
    const send = async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
      if (command.constructor.name === 'CopyObjectCommand') throw gone('NoSuchKey')
      throw new Error(`unexpected ${command.constructor.name}`)
    }
    const heal = createSunoSplitS3Store({
      s3: { send } as unknown as S3Client,
      bucket: 'relay',
    })
    await expect(heal.archiveInboundObject(key, processed)).resolves.toBeUndefined()

    let copies = 0
    const afterCopy = async (command: {
      constructor: { name: string }
      input: Record<string, unknown>
    }) => {
      if (command.constructor.name === 'CopyObjectCommand') {
        copies += 1
        return {}
      }
      if (command.constructor.name === 'HeadObjectCommand') throw gone('NoSuchKey')
      throw new Error(`unexpected ${command.constructor.name}`)
    }
    const goneAfterCopy = createSunoSplitS3Store({
      s3: { send: afterCopy } as unknown as S3Client,
      bucket: 'relay',
    })
    await expect(goneAfterCopy.archiveInboundObject(key, processed)).resolves.toBeUndefined()
    expect(copies).toBe(1)
  })

  it('treats DeleteObject 404 after a successful copy as success', async () => {
    let deletes = 0
    const send = async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
      if (command.constructor.name === 'CopyObjectCommand') return {}
      if (command.constructor.name === 'HeadObjectCommand') {
        return { VersionId: processed }
      }
      if (command.constructor.name === 'DeleteObjectCommand') {
        deletes += 1
        throw gone('NoSuchKey')
      }
      throw new Error(`unexpected ${command.constructor.name}`)
    }
    const store = createSunoSplitS3Store({
      s3: { send } as unknown as S3Client,
      bucket: 'relay',
    })
    await expect(store.archiveInboundObject(key, processed)).resolves.toBeUndefined()
    expect(deletes).toBe(1)
  })

  it('refuses a non-inbound key', async () => {
    const send = async () => {
      throw new Error('must not call S3')
    }
    const store = createSunoSplitS3Store({
      s3: { send } as unknown as S3Client,
      bucket: 'relay',
    })
    await expect(store.archiveInboundObject(`${SUNO_SPLIT_PREFIX}1/patient/x.csv`, 'v1')).rejects.toThrow(
      'not inbound',
    )
    await expect(store.archiveInboundObject(key, '')).rejects.toThrow('versionId is required')
  })
})

describe('isGoneS3Error', () => {
  it('matches NoSuchKey and HTTP 404', () => {
    expect(isGoneS3Error(gone('NoSuchKey'))).toBe(true)
    expect(isGoneS3Error(gone('NoSuchVersion'))).toBe(true)
    expect(isGoneS3Error(new Error('boom'))).toBe(false)
  })
})
