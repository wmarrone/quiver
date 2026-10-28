import { GetObjectCommand, type S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { putFetchItem } from '../audit/auditRow.js'
import { purposeCheck } from '../audit/purposeCheck.js'
import { logInfo } from '../log.js'

const EXPIRES_SECONDS = 900

export async function presignPack(input: {
  s3: S3Client
  dynamo: DynamoDBClient
  auditTable: string
  bucket: string
  runId: string
  operatorArn: string
  purpose: string
  pepper: string
}): Promise<string> {
  purposeCheck(input.purpose)
  const key = `packs/${input.runId}.sql.gz`
  const url = await getSignedUrl(
    input.s3,
    new GetObjectCommand({ Bucket: input.bucket, Key: key }),
    { expiresIn: EXPIRES_SECONDS },
  )
  await putFetchItem(input.dynamo, input.auditTable, {
    runId: input.runId,
    operatorArn: input.operatorArn,
    purpose: input.purpose,
    pepper: input.pepper,
  })
  logInfo('presigned pack', { runId: input.runId, expiresIn: EXPIRES_SECONDS })
  return url
}
