import type { Readable } from 'node:stream'
import type {
  SunoFeedKind,
  SunoInboundDropKind,
  SunoInboundDropStatus,
  SunoInboundFailureReason,
  SunoInboundFileStatus,
} from '@quiver/types'

export type SunoInboundObjectMeta = {
  key: string
  lastModified: Date
  size: number
  versionId: string
}

/** List-only inbox row. S3 ListBucket has no VersionId — `versionId` is then null. */
export type SunoInboundInboxMeta = {
  key: string
  lastModified: Date
  size: number
  versionId: string | null
}

export type SunoGetObjectResult = {
  body: Readable
  contentLength: number | null
}

export type SunoSplitObjectStore = {
  listInboundCsvs(): Promise<SunoInboundObjectMeta[]>
  /** ListBucket / FS readdir only. Never Head or Get. */
  listInboundInbox(): Promise<SunoInboundInboxMeta[]>
  getObjectStream(key: string, versionId: string): Promise<SunoGetObjectResult>
  /** Current-object Get by key, practice-bound (Sage publisher + feed walker). */
  getObjectStreamByKey(key: string, claimedPracticeId: string): Promise<SunoGetObjectResult>
  /** Archive-prefix Get for Phase 6a when the split object is gone. Never inbound. */
  getArchiveObjectStreamByKey(key: string): Promise<SunoGetObjectResult>
  putObject(key: string, body: Readable, contentLength: number): Promise<void>
  /** Copy the processed inbound version to archive, then two-branch delete. */
  archiveInboundObject(key: string, versionId: string): Promise<void>
}

/** Feed walker: split Get. Phase 6a may also Get archive. Never inbound. */
export type SunoSplitGetStore = Pick<SunoSplitObjectStore, 'getObjectStreamByKey'> & {
  getArchiveObjectStreamByKey?: SunoSplitObjectStore['getArchiveObjectStreamByKey']
}

export function asSplitGetStore(store: SunoSplitObjectStore): SunoSplitGetStore {
  return {
    getObjectStreamByKey: (key, claimedPracticeId) =>
      store.getObjectStreamByKey(key, claimedPracticeId),
    getArchiveObjectStreamByKey: (key) => store.getArchiveObjectStreamByKey(key),
  }
}

export type SunoSplitDropInsert = {
  sourceBucket: string
  sourceKey: string
  sourceVersionId: string
  sourceFingerprint: string
  kind: SunoInboundDropKind
  deliveryId: string | null
  objectBytes: string
  rowCount: number
  rowsUnassigned: number
  rowsMalformed: number
  practiceCount: number
  status: SunoInboundDropStatus
  failureReason: SunoInboundFailureReason | null
  headerLine: string | null
  headerNewline: '\n' | '\r\n' | null
  receivedAt: Date
  splitFinishedAt: Date | null
}

export type SunoSplitFileInsert = {
  sunoPracticeId: string
  kind: SunoFeedKind
  splitS3Key: string
  rowCount: number
  minSourceUpdatedAt: Date | null
  maxSourceUpdatedAt: Date | null
  status: SunoInboundFileStatus
}

export type SunoSplitExistingDrop = {
  id: number
  slug: string
  status: SunoInboundDropStatus
  failureReason: SunoInboundFailureReason | null
}

export type SunoSplitLogStore = {
  findByFingerprint(fingerprint: string): Promise<SunoSplitExistingDrop | null>
  /** Insert or update the drop and replace its practice-file rows in one transaction. */
  commitDrop(
    existingId: number | null,
    drop: SunoSplitDropInsert,
    files: SunoSplitFileInsert[],
  ): Promise<{ id: number; slug: string }>
  listDropsForWarnings(receivedSince: Date): Promise<
    Array<{ deliveryId: string | null; receivedAt: Date; kind: SunoInboundDropKind }>
  >
  listStaleIncompleteDrops(
    receivedBefore: Date,
  ): Promise<Array<{ sourceKey: string; receivedAt: Date }>>
}
