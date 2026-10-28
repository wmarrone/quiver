import { DeleteItemCommand, PutItemCommand, type DynamoDBClient } from '@aws-sdk/client-dynamodb'

export const LOCK_ID = 'sanitize'
export const LOCK_TTL_SECONDS = 10800

function conditionalFailure(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: string }).name === 'ConditionalCheckFailedException'
  )
}

/**
 * Lock table quiver-sanitize-lock. Job role: dynamodb:PutItem, GetItem, DeleteItem.
 * An absent or expired item can be taken. TTL expires_at is now + 10800 seconds.
 * Release deletes only the item whose run_id matches.
 */
export async function acquireLock(
  dynamo: DynamoDBClient,
  tableName: string,
  runId: string,
  nowMs: number = Date.now(),
): Promise<void> {
  const nowSeconds = Math.floor(nowMs / 1000)
  await dynamo.send(
    new PutItemCommand({
      TableName: tableName,
      ConditionExpression: 'attribute_not_exists(lock_id) OR expires_at < :now',
      ExpressionAttributeValues: { ':now': { N: String(nowSeconds) } },
      Item: {
        lock_id: { S: LOCK_ID },
        run_id: { S: runId },
        expires_at: { N: String(nowSeconds + LOCK_TTL_SECONDS) },
      },
    }),
  )
}

export async function releaseLock(
  dynamo: DynamoDBClient,
  tableName: string,
  runId: string,
): Promise<void> {
  try {
    await dynamo.send(
      new DeleteItemCommand({
        TableName: tableName,
        Key: { lock_id: { S: LOCK_ID } },
        ConditionExpression: 'run_id = :run',
        ExpressionAttributeValues: { ':run': { S: runId } },
      }),
    )
  } catch (error) {
    if (!conditionalFailure(error)) throw error
  }
}
