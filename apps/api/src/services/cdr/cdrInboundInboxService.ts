import { S3Client } from '@aws-sdk/client-s3'
import {
  SUNO_INBOUND_INBOX_LIST_CAP,
  isSunoInboundKey,
  type CdrInboundInboxResponse,
} from '@quiver/types'
import {
  getEnvName,
  getAwsRegion,
  getFileRelayBackend,
  getFileRelayRoot,
  tryGetFileRelayBucket,
} from '../../config/env'
import { createFileRelayStore } from './sunoSplit/createFileRelayStore'
import type { SunoSplitObjectStore } from './sunoSplit/sunoSplitPorts'

/** R0.5: API Lists inbound so operators see stuck files live. Never Head/Get. */
export function tryCreateInboundInboxStore(): SunoSplitObjectStore | null {
  const bucket = tryGetFileRelayBucket()
  if (bucket == null) return null
  const backend = getFileRelayBackend()
  const root = getFileRelayRoot()
  if (backend === 'fs' && (root == null || root.length === 0)) {
    return null
  }
  const s3 = backend === 's3' ? new S3Client({ region: getAwsRegion() }) : undefined
  return createFileRelayStore({
    backend,
    envName: getEnvName(),
    bucket,
    root,
    s3,
  })
}

export function createCdrInboundInboxService(store: SunoSplitObjectStore | null) {
  return {
    async listInbox(): Promise<CdrInboundInboxResponse> {
      if (store == null) {
        return { configured: false, objects: [], truncated: false, listedCount: 0 }
      }
      const listed = await store.listInboundInbox()
      const filtered = listed.filter(
        (row) => isSunoInboundKey(row.key) && row.key.toLowerCase().endsWith('.csv'),
      )
      filtered.sort((a, b) => b.lastModified.getTime() - a.lastModified.getTime())
      const truncated = filtered.length > SUNO_INBOUND_INBOX_LIST_CAP
      const slice = truncated ? filtered.slice(0, SUNO_INBOUND_INBOX_LIST_CAP) : filtered
      return {
        configured: true,
        objects: slice.map((row) => ({
          key: row.key,
          size: row.size,
          lastModified: row.lastModified.toISOString(),
          versionId: row.versionId,
        })),
        truncated,
        listedCount: filtered.length,
      }
    },
  }
}
