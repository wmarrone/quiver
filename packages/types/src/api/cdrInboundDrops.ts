export type {
  CdrInboundDropRow,
  CdrInboundDropsResponse,
  CdrInboundMissingTypeWarning,
  CdrInboundPracticeFileRow,
} from '../schemas/cdrInboundDrops.js'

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
