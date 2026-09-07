import type { S3Client } from '@aws-sdk/client-s3'
import path from 'node:path'
import { createSunoSplitFsStore } from './sunoSplitFs'
import { createSunoSplitS3Store } from './sunoSplitS3'
import type { SunoSplitObjectStore } from './sunoSplitPorts'

export type FileRelayBackend = 's3' | 'fs'

export type FileRelayStoreOpts = {
  backend: FileRelayBackend
  envName: string
  bucket: string
  root?: string
  s3?: S3Client
}

export function createFileRelayStore(opts: FileRelayStoreOpts): SunoSplitObjectStore {
  if (opts.backend === 'fs') {
    if (opts.envName !== 'dev') {
      throw new Error('FILE_RELAY_BACKEND=fs is only allowed when QUIVER_ENV=dev')
    }
    if (opts.root == null || opts.root.length === 0 || !path.isAbsolute(opts.root)) {
      throw new Error('FILE_RELAY_ROOT must be an absolute path when FILE_RELAY_BACKEND=fs')
    }
    return createSunoSplitFsStore({ root: opts.root })
  }
  if (opts.backend !== 's3') {
    // Unreachable once `backend` is `'s3' | 'fs'`. Unknown values throw in getFileRelayBackend.
    throw new Error(`FILE_RELAY_BACKEND must be s3 or fs`)
  }
  if (opts.s3 == null) {
    throw new Error('suno-split: S3 client is required when FILE_RELAY_BACKEND=s3')
  }
  return createSunoSplitS3Store({ s3: opts.s3, bucket: opts.bucket })
}
