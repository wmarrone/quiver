import { PutItemCommand, type AttributeValue, type DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { purposeCheck } from './purposeCheck.js'

export const AUDIT_RUN_KEYS = [
  'pk',
  'run_id',
  'operator_arn',
  'source_cluster',
  'clone_id',
  'clone_kind',
  'as_of',
  'map_version',
  'map_sha256',
  'sanitizer_commit',
  'census_edition',
  'census_sha256',
  'smoke',
  'json_walk_ms',
  'pack_key',
  'pack_sha256',
  'target',
] as const

export type AuditSmoke = 'pass' | 'fail' | 'not_run'
export type CloneKind = 'clone' | 'snapshot'

export interface AuditRunFields {
  pk: string
  run_id: string
  operator_arn: string
  source_cluster: string
  clone_id: string
  clone_kind: CloneKind
  as_of: string
  map_version: number
  map_sha256: string
  sanitizer_commit: string
  census_edition: string
  census_sha256: string
  smoke: AuditSmoke
  json_walk_ms: number
  pack_key: string | null
  pack_sha256: string | null
  target: 'portable_pack'
}

export interface AuditRunInput {
  runId: string
  operatorArn: string
  cloneKind: CloneKind
  asOf: string
  mapVersion: number
  mapSha256: string
  sanitizerCommit: string
  censusEdition: string
  censusSha256: string
  smoke: AuditSmoke
  jsonWalkMs: number
  packKey: string | null
  packSha256: string | null
  pepper: string
}

const RUN_ID = /^\d{8}-[0-9a-f]{8}$/
const HEX_64 = /^[0-9a-f]{64}$/
const HEX_40 = /^[0-9a-f]{40}$/

export function assertShape(fields: AuditRunFields): void {
  if (!RUN_ID.test(fields.run_id)) throw new Error('audit run_id is not the generated format')
  if (!HEX_64.test(fields.map_sha256) || !HEX_64.test(fields.census_sha256)) {
    throw new Error('audit hash is not 64 hex')
  }
  if (!HEX_40.test(fields.sanitizer_commit)) throw new Error('audit sanitizer_commit is not 40 hex')
  if (fields.pk !== `run#${fields.run_id}`) throw new Error('audit pk does not match the run id')
  if (fields.clone_id !== `quiver-sanitize-${fields.run_id}`)
    throw new Error('audit clone_id does not match')
  if (!Number.isFinite(fields.json_walk_ms) || fields.json_walk_ms < 0)
    throw new Error('audit json_walk_ms is invalid')
  if (Object.keys(fields).length !== AUDIT_RUN_KEYS.length)
    throw new Error('audit run item must have 17 attributes')
}

function assertNoSecret(fields: AuditRunFields, pepper: string): void {
  for (const [key, value] of Object.entries(fields)) {
    if (typeof value === 'number' || value === null) continue
    if (pepper.length > 0 && value === pepper) throw new Error('audit item matches the pepper')
    if (key !== 'operator_arn' && value.includes('@'))
      throw new Error(`audit item ${key} contains @`)
  }
}

export function buildAuditRun(input: AuditRunInput): AuditRunFields {
  const fields: AuditRunFields = {
    pk: `run#${input.runId}`,
    run_id: input.runId,
    operator_arn: input.operatorArn,
    source_cluster: 'quiver-prod-aurora',
    clone_id: `quiver-sanitize-${input.runId}`,
    clone_kind: input.cloneKind,
    as_of: input.asOf,
    map_version: input.mapVersion,
    map_sha256: input.mapSha256,
    sanitizer_commit: input.sanitizerCommit,
    census_edition: input.censusEdition,
    census_sha256: input.censusSha256,
    smoke: input.smoke,
    json_walk_ms: input.jsonWalkMs,
    pack_key: input.packKey,
    pack_sha256: input.packSha256,
    target: 'portable_pack',
  }
  assertShape(fields)
  assertNoSecret(fields, input.pepper)
  return fields
}

export function toAttributeValues(fields: AuditRunFields): Record<string, AttributeValue> {
  const item: Record<string, AttributeValue> = {}
  for (const key of AUDIT_RUN_KEYS) {
    const value = fields[key]
    if (value === null) item[key] = { NULL: true }
    else if (typeof value === 'number') item[key] = { N: String(value) }
    else item[key] = { S: value }
  }
  return item
}

/**
 * Append-only audit table. PutItem ConditionExpression attribute_not_exists(pk).
 * IAM Deny on UpdateItem, DeleteItem, and BatchWriteItem for every sanitize role.
 * No patient, hostname, or pepper attribute.
 */
export async function putAuditRun(
  client: DynamoDBClient,
  tableName: string,
  input: AuditRunInput,
): Promise<AuditRunFields> {
  const fields = buildAuditRun(input)
  await client.send(
    new PutItemCommand({
      TableName: tableName,
      Item: toAttributeValues(fields),
      ConditionExpression: 'attribute_not_exists(pk)',
    }),
  )
  return fields
}

export interface FetchInput {
  runId: string
  operatorArn: string
  purpose: string
  nowMs?: number
  pepper: string
}

export interface FetchFields {
  pk: string
  run_id: string
  operator_arn: string
  purpose: string
  expires_at: number
}

export function buildFetchItem(input: FetchInput): FetchFields {
  purposeCheck(input.purpose)
  const epoch = Math.floor((input.nowMs ?? Date.now()) / 1000)
  const fields: FetchFields = {
    pk: `fetch#${input.runId}#${epoch}`,
    run_id: input.runId,
    operator_arn: input.operatorArn,
    purpose: input.purpose,
    expires_at: epoch + 900,
  }
  for (const [key, value] of Object.entries(fields)) {
    if (typeof value !== 'string') continue
    if (input.pepper.length > 0 && value === input.pepper)
      throw new Error('audit item matches the pepper')
    if (key !== 'operator_arn' && value.includes('@'))
      throw new Error(`audit item ${key} contains @`)
  }
  return fields
}

export async function putFetchItem(
  client: DynamoDBClient,
  tableName: string,
  input: FetchInput,
): Promise<FetchFields> {
  const fields = buildFetchItem(input)
  const item: Record<string, AttributeValue> = {
    pk: { S: fields.pk },
    run_id: { S: fields.run_id },
    operator_arn: { S: fields.operator_arn },
    purpose: { S: fields.purpose },
    expires_at: { N: String(fields.expires_at) },
  }
  await client.send(
    new PutItemCommand({
      TableName: tableName,
      Item: item,
      ConditionExpression: 'attribute_not_exists(pk)',
    }),
  )
  return fields
}
