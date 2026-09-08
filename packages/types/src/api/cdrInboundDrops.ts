import type {
  SunoFeedKind,
  SunoInboundDropKind,
  SunoInboundDropStatus,
  SunoInboundFailureReason,
  SunoInboundFileStatus,
} from '../sunoFeed.js'

export type CdrInboundPracticeFileRow = {
  slug: string
  sunoPracticeId: string
  kind: SunoFeedKind
  splitS3Key: string
  rowCount: number
  minSourceUpdatedAt: string | null
  maxSourceUpdatedAt: string | null
  status: SunoInboundFileStatus
  orgSlug: string | null
  orgName: string | null
}

export type CdrInboundDropRow = {
  slug: string
  sourceKey: string
  sourceVersionId: string
  kind: SunoInboundDropKind
  deliveryId: string | null
  objectBytes: number
  rowCount: number
  rowsUnassigned: number
  rowsMalformed: number
  practiceCount: number
  status: SunoInboundDropStatus
  failureReason: SunoInboundFailureReason | null
  receivedAt: string
  splitFinishedAt: string | null
  countMismatch: boolean
  files: CdrInboundPracticeFileRow[]
}

export type CdrInboundMissingTypeWarning = {
  nightKey: string
  missingKinds: SunoFeedKind[]
  noDrop: boolean
}

export type CdrInboundDropsResponse = {
  drops: CdrInboundDropRow[]
  missingTypeWarnings: CdrInboundMissingTypeWarning[]
}

export type CdrInboundInboxObject = {
  key: string
  size: number
  lastModified: string
  /** Present on the local FS store. S3 ListBucket has no VersionId — join by key then. */
  versionId: string | null
}

export type CdrInboundInboxResponse = {
  configured: boolean
  objects: CdrInboundInboxObject[]
  truncated: boolean
  listedCount: number
}
