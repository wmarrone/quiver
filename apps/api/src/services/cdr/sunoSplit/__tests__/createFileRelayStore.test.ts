import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import type { S3Client } from '@aws-sdk/client-s3'
import { SUNO_SPLIT_PREFIX } from '@quiver/types'
import { createFileRelayStore } from '../createFileRelayStore'
import { createSunoSplitS3Store } from '../sunoSplitS3'

describe('createFileRelayStore', () => {
  it('rejects fs outside QUIVER_ENV=dev', () => {
    for (const envName of ['test', 'staging', 'prod']) {
      expect(() =>
        createFileRelayStore({
          backend: 'fs',
          envName,
          bucket: 'local-file-relay',
          root: '/tmp/relay',
        }),
      ).toThrow('only allowed when QUIVER_ENV=dev')
    }
  })

  it('rejects fs without an absolute FILE_RELAY_ROOT', () => {
    expect(() =>
      createFileRelayStore({
        backend: 'fs',
        envName: 'dev',
        bucket: 'local-file-relay',
      }),
    ).toThrow('absolute path')
    expect(() =>
      createFileRelayStore({
        backend: 'fs',
        envName: 'dev',
        bucket: 'local-file-relay',
        root: 'relative/path',
      }),
    ).toThrow('absolute path')
  })

  it('fs + dev + absolute root returns the filesystem store', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'suno-factory-'))
    try {
      const store = createFileRelayStore({
        backend: 'fs',
        envName: 'dev',
        bucket: 'local-file-relay',
        root,
      })
      const splitKey = `${SUNO_SPLIT_PREFIX}1/patient/x.csv`
      await store.putObject(splitKey, Readable.from('a'), 1)
      expect(await readFile(path.join(root, splitKey), 'utf8')).toBe('a')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('s3 in prod constructs the S3 store and ignores FILE_RELAY_ROOT', async () => {
    const send = vi.fn(async () => ({}))
    const s3 = { send } as unknown as S3Client
    const store = createFileRelayStore({
      backend: 's3',
      envName: 'prod',
      bucket: 'quiver-prod-file-relay',
      root: '/tmp/should-be-ignored',
      s3,
    })
    const viaS3 = createSunoSplitS3Store({ s3, bucket: 'quiver-prod-file-relay' })
    expect(store.putObject).toBeTypeOf('function')
    expect(viaS3.putObject).toBeTypeOf('function')
    await store.putObject(`${SUNO_SPLIT_PREFIX}1/patient/x.csv`, Readable.from('a'), 1)
    expect(send).toHaveBeenCalled()
  })
})
