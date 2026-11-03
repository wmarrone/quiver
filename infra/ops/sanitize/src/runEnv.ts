import type { Readable } from 'node:stream'
import type { ECSClient } from '@aws-sdk/client-ecs'
import type { RDSClient } from '@aws-sdk/client-rds'
import type { S3Client } from '@aws-sdk/client-s3'
import type { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import type { AuditSink } from './audit/auditRecord.js'
import type { TaskIdentity } from './isolate/liveRuns.js'
import type { DumpSpawn } from './pack/packDump.js'
import type { ImageDocuments } from './pin/imageSchema.js'
import type { PinDecision, TaskPinView } from './pin/pinCheck.js'
import type { TaskDocument, TaskTag } from './pin/taskPin.js'
import type { PipelineConn } from './sanitizeConnection.js'

export interface RunEnv {
  rds: RDSClient
  ecs: ECSClient
  /** This task's own ARN and cluster, from the container metadata. Throws if unreadable. */
  taskIdentity: () => Promise<TaskIdentity>
  /** The `/task` document. A shape other than the documented one fails closed. */
  readTaskDocument: () => Promise<TaskDocument>
  /** Tags on this task. A throw is `lookup_failed` before the clone. */
  listTaskTags: (taskArn: string) => Promise<readonly TaskTag[]>
  /** The shared pin, including this task's revision and image. Does not wait. */
  resolvePin: (task: TaskPinView) => Promise<{ decision: PinDecision }>
  /** Baked image commit. A missing file is recorded and does not refuse. */
  imageCommit: () => string | null
  /** Baked migration and safe-column documents. The task loads the image copies when this is omitted. */
  imageDocuments?: ImageDocuments
  /** Called after the allowed schema check, before the scan and the dump. */
  afterSchemaCheck?: () => Promise<void> | void
  secrets: SecretsManagerClient
  s3: S3Client
  /** One JSON line per run event. A failed start write stops the run before the clone call. */
  audit: AuditSink
  connect: (target: { host: string; password: string }) => Promise<PipelineConn>
  pepperSecretId: string
  mapPath: string
  determinationPath: string
  /** Fixture pin. The cloud entry point leaves this unset. */
  addendumPin?: string | null
  securityGroupId: string
  subnetGroupName: string
  bucket: string
  kmsKeyId: string
  sanitizerCommit: string
  operatorArn: string
  censusEdition: string
  censusSha256: string
  populations?: Record<string, number>
  mysqldumpVersion: () => Promise<string>
  spawnDump?: DumpSpawn
  putBody?: (key: string, body: Readable) => Promise<void>
  database: string
  dbUser: string
  sleep?: (ms: number) => Promise<void>
  /** Registers a SIGTERM handler and returns its remover. Defaults to `process.once`. */
  onTerminate?: (handler: () => void) => () => void
  /** Called after the aborted line is written. Defaults to `process.exit`. */
  exit?: (code: number) => void
}
