import { DynamoDBClient, PutItemCommand } from '@aws-sdk/client-dynamodb'
import { mockClient } from 'aws-sdk-client-mock'
import { describe, expect, it } from 'vitest'
import {
  AUDIT_RUN_KEYS,
  assertShape,
  buildAuditRun,
  buildFetchItem,
  putAuditRun,
  putFetchItem,
  toAttributeValues,
} from './auditRow.js'

const runId = '20261028-abcd1234'
const hex64 = 'a'.repeat(64)
const pepper = 'pepper-fixture-value'

function input(overrides: Partial<Parameters<typeof buildAuditRun>[0]> = {}) {
  return {
    runId,
    operatorArn: 'arn:aws:iam::1:role/sanitize-operator',
    cloneKind: 'clone' as const,
    asOf: '2026-10-28T12:00:00.000Z',
    mapVersion: 5,
    mapSha256: hex64,
    sanitizerCommit: 'b'.repeat(40),
    censusEdition: '2020 Census DHC Table P1',
    censusSha256: 'c'.repeat(64),
    smoke: 'not_run' as const,
    jsonWalkMs: 0,
    packKey: null,
    packSha256: null,
    pepper,
    ...overrides,
  }
}

describe('auditRow (QVR-19-AC9, QVR-19-AC20, QVR-19-AC39)', () => {
  const dynamo = mockClient(DynamoDBClient)

  it('writes exactly the 17 run attributes and refuses a pepper or an at-sign', async () => {
    dynamo.reset()
    dynamo.on(PutItemCommand).resolves({})
    const fields = await putAuditRun(new DynamoDBClient({}), 'quiver-sanitize-audit', input())
    expect(Object.keys(fields).sort()).toEqual([...AUDIT_RUN_KEYS].sort())
    expect(fields.source_cluster).toBe('quiver-prod-aurora')
    expect(fields.target).toBe('portable_pack')
    expect(fields.pk).toBe(`run#${runId}`)
    const put = dynamo.commandCalls(PutItemCommand)[0]?.args[0].input
    expect(put?.ConditionExpression).toBe('attribute_not_exists(pk)')
    expect(put?.Item?.pack_key).toEqual({ NULL: true })
    expect(JSON.stringify(put?.Item).includes(pepper)).toBe(false)
    expect(() => buildAuditRun(input({ censusEdition: 'a@b' }))).toThrow(/contains @/)
    expect(buildAuditRun(input({ operatorArn: 'arn:aws:iam::1:user/a@b' })).operator_arn).toContain(
      '@',
    )
    expect(() => buildAuditRun(input({ censusEdition: pepper }))).toThrow(/pepper/)
    expect(toAttributeValues(fields).map_version).toEqual({ N: '5' })
  })

  it('records a fetch purpose for 900 seconds and rejects an email', async () => {
    dynamo.reset()
    dynamo.on(PutItemCommand).resolves({})
    const now = Date.parse('2026-10-28T12:00:00Z')
    const fields = await putFetchItem(new DynamoDBClient({}), 'quiver-sanitize-audit', {
      runId,
      operatorArn: 'arn:aws:iam::1:role/sanitize-operator',
      purpose: 'QA walk of the audiology report',
      nowMs: now,
      pepper,
    })
    expect(fields.expires_at).toBe(Math.floor(now / 1000) + 900)
    expect(dynamo.commandCalls(PutItemCommand)[0]?.args[0].input.ConditionExpression).toBe(
      'attribute_not_exists(pk)',
    )
    expect(() =>
      buildFetchItem({
        runId,
        operatorArn: 'arn:aws:iam::1:role/sanitize-operator',
        purpose: 'mail a@b.example',
        pepper,
      }),
    ).toThrow(/email/)
    expect(() =>
      buildFetchItem({
        runId,
        operatorArn: pepper,
        purpose: pepper,
        pepper,
      }),
    ).toThrow(/pepper/)
    expect(() =>
      buildFetchItem({
        runId,
        operatorArn: 'arn:aws:iam::1:role/sanitize-operator',
        purpose: 'QA @',
        pepper,
      }),
    ).toThrow(/contains @/)
  })

  it('rejects a malformed run item field by field', () => {
    const fields = buildAuditRun(input())
    expect(() => buildAuditRun(input({ runId: 'nope' }))).toThrow(/run_id/)
    expect(() => buildAuditRun(input({ censusSha256: 'ab' }))).toThrow(/64 hex/)
    expect(() => buildAuditRun(input({ sanitizerCommit: 'zz' }))).toThrow(/40 hex/)
    expect(() => buildAuditRun(input({ jsonWalkMs: -1 }))).toThrow(/json_walk_ms/)
    expect(() => assertShape({ ...fields, pk: 'other' })).toThrow(/pk/)
    expect(() => assertShape({ ...fields, clone_id: 'other' })).toThrow(/clone_id/)
    expect(() => assertShape({ ...fields, json_walk_ms: Number.NaN })).toThrow(/json_walk_ms/)
    expect(() => assertShape({ ...fields, extra: 'x' } as typeof fields)).toThrow(/17/)
  })
})
