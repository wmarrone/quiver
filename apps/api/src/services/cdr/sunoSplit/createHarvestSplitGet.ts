import { S3Client } from '@aws-sdk/client-s3'
import {
  getAwsRegion,
  getEnvName,
  getFileRelayBackend,
  getFileRelayRoot,
  tryGetFileRelayBucket,
} from '../../../config/env'
import { createFileRelayStore } from './createFileRelayStore'
import { asSplitGetStore, type SunoSplitGetStore } from './sunoSplitPorts'

export function tryCreateHarvestSplitGet(): SunoSplitGetStore | undefined {
  const backend = getFileRelayBackend()
  const bucket = tryGetFileRelayBucket()
  if (backend === 's3' && bucket == null) return undefined
  try {
    const store = createFileRelayStore({
      backend,
      envName: getEnvName(),
      bucket: bucket ?? 'local-file-relay',
      root: getFileRelayRoot(),
      s3: backend === 's3' ? new S3Client({ region: getAwsRegion() }) : undefined,
    })
    return asSplitGetStore(store)
  } catch (err) {
    console.error(
      '[cdr-harvest] file-relay store unavailable',
      err instanceof Error ? err.message : 'error',
    )
    return undefined
  }
}
