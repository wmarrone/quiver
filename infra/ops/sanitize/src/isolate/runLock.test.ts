import { DeleteItemCommand, DynamoDBClient, PutItemCommand } from '@aws-sdk/client-dynamodb'
import { mockClient } from 'aws-sdk-client-mock'
import { describe, expect, it } from 'vitest'
import { acquireLock, LOCK_TTL_SECONDS, releaseLock } from './runLock.js'

describe('runLock (QVR-19-AC18)', () => {
  const dynamo = mockClient(DynamoDBClient)

  it('puts the sanitize lock only when the key is absent and deletes it on release', async () => {
    dynamo.reset()
    const now = Date.parse('2026-10-28T12:00:00Z')
    dynamo.on(PutItemCommand).resolves({})
    dynamo.on(DeleteItemCommand).resolves({})
    await acquireLock(new DynamoDBClient({}), 'quiver-sanitize-lock', '20261028-abcd1234', now)
    const put = dynamo.commandCalls(PutItemCommand)[0]?.args[0].input
    expect(put?.ConditionExpression).toBe('attribute_not_exists(lock_id) OR expires_at < :now')
    expect(put?.ExpressionAttributeValues?.[':now']).toEqual({ N: String(Math.floor(now / 1000)) })
    expect(put?.Item?.lock_id).toEqual({ S: 'sanitize' })
    expect(put?.Item?.run_id).toEqual({ S: '20261028-abcd1234' })
    expect(put?.Item?.expires_at).toEqual({ N: String(Math.floor(now / 1000) + LOCK_TTL_SECONDS) })
    expect(LOCK_TTL_SECONDS).toBe(10800)
    await releaseLock(new DynamoDBClient({}), 'quiver-sanitize-lock', '20261028-abcd1234')
    const deleted = dynamo.commandCalls(DeleteItemCommand)[0]?.args[0].input
    expect(deleted?.Key).toEqual({ lock_id: { S: 'sanitize' } })
    expect(deleted?.ConditionExpression).toBe('run_id = :run')
    expect(deleted?.ExpressionAttributeValues?.[':run']).toEqual({ S: '20261028-abcd1234' })
  })

  it('takes an expired lock, refuses a live lock, and leaves another run in place', async () => {
    dynamo.reset()
    const now = Date.parse('2026-10-28T12:00:00Z')
    const nowSeconds = Math.floor(now / 1000)
    let item: { run_id: string; expires_at: number } | undefined = {
      run_id: '20261028-aaaaaaaa',
      expires_at: nowSeconds - 1,
    }
    const client = new DynamoDBClient({})
    dynamo.on(PutItemCommand).callsFake((input) => {
      const nowValue = Number(input.ExpressionAttributeValues?.[':now']?.N ?? '0')
      const absent = item === undefined
      const expired =
        item !== undefined &&
        (input.ConditionExpression ?? '').includes('expires_at < :now') &&
        item.expires_at < nowValue
      if (!absent && !expired) {
        const error = new Error('conditional')
        error.name = 'ConditionalCheckFailedException'
        throw error
      }
      item = {
        run_id: input.Item?.run_id?.S ?? '',
        expires_at: Number(input.Item?.expires_at?.N ?? '0'),
      }
      return {}
    })
    dynamo.on(DeleteItemCommand).callsFake((input) => {
      const expected = input.ExpressionAttributeValues?.[':run']?.S
      if ((input.ConditionExpression ?? '').includes('run_id') && item?.run_id !== expected) {
        const error = new Error('conditional')
        error.name = 'ConditionalCheckFailedException'
        throw error
      }
      item = undefined
      return {}
    })
    await acquireLock(client, 'quiver-sanitize-lock', '20261028-abcd1234', now)
    expect(item?.run_id).toBe('20261028-abcd1234')
    item = { run_id: '20261028-abcd1234', expires_at: nowSeconds + LOCK_TTL_SECONDS }
    await expect(
      acquireLock(client, 'quiver-sanitize-lock', '20261028-bbbbbbbb', now),
    ).rejects.toMatchObject({
      name: 'ConditionalCheckFailedException',
    })
    await releaseLock(client, 'quiver-sanitize-lock', '20261028-bbbbbbbb')
    expect(item?.run_id).toBe('20261028-abcd1234')
  })

  it('rethrows a release failure that is not a conditional check', async () => {
    dynamo.reset()
    dynamo.on(DeleteItemCommand).rejects(new Error('throttled'))
    await expect(
      releaseLock(new DynamoDBClient({}), 'quiver-sanitize-lock', '20261028-abcd1234'),
    ).rejects.toThrow(/throttled/)
  })

  it('a second lock put fails', async () => {
    dynamo.reset()
    dynamo.on(PutItemCommand).rejects({ name: 'ConditionalCheckFailedException' })
    await expect(
      acquireLock(new DynamoDBClient({}), 'quiver-sanitize-lock', '20261028-abcd1234', 0),
    ).rejects.toMatchObject({
      name: 'ConditionalCheckFailedException',
    })
  })
})
