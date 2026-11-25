import {
  CloudWatchLogsClient,
  CreateLogStreamCommand,
  PutLogEventsCommand,
} from '@aws-sdk/client-cloudwatch-logs'
import { mockClient } from 'aws-sdk-client-mock'
import { beforeEach, describe, expect, it } from 'vitest'
import { createAuditSink } from './auditRecord.js'
import { buildStopIntent, buildStopOutcome, STOP_REASON, stopStream } from './stopRecord.js'

const RUN_ID = '20261028-abcd1234'
const OPERATOR = 'arn:aws:sts::1:assumed-role/sanitize-operator/someone@example.invalid'

describe('stop audit records (QVR-256 slice 6)', () => {
  it('names one stream per stop by run and epoch second', () => {
    expect(stopStream(RUN_ID, 1_800_000_000_999)).toBe(`stop/${RUN_ID}/1800000000`)
    expect(() => stopStream('not-a-run', 1)).toThrow(/run id/)
  })

  it('stamps the outcome with the current time when none is given', () => {
    const before = Date.now()
    const line = buildStopOutcome({ runId: RUN_ID, operatorArn: OPERATOR, outcome: 'stopped' })
    const at = Date.parse(String(line.at))
    expect(at).toBeGreaterThanOrEqual(before)
    expect(at).toBeLessThanOrEqual(Date.now())
  })

  it('builds the intent and the outcome with the run id, the operator session and a fixed reason', () => {
    const intent = buildStopIntent({ runId: RUN_ID, operatorArn: OPERATOR, nowMs: 0 })
    expect(intent).toEqual({
      event: 'stop.intent',
      run_id: RUN_ID,
      operator_arn: OPERATOR,
      reason: STOP_REASON,
      at: '1970-01-01T00:00:00.000Z',
    })
    const outcome = buildStopOutcome({
      runId: RUN_ID,
      operatorArn: OPERATOR,
      outcome: 'failed',
      nowMs: 0,
    })
    expect(outcome).toMatchObject({ event: 'stop.outcome', outcome: 'failed', run_id: RUN_ID })
    expect(() => buildStopIntent({ runId: 'x', operatorArn: OPERATOR })).toThrow(/run id/)
    expect(() =>
      buildStopOutcome({ runId: 'x', operatorArn: OPERATOR, outcome: 'stopped' }),
    ).toThrow(/run id/)
    expect(Object.keys(buildStopIntent({ runId: RUN_ID, operatorArn: OPERATOR })).sort()).toEqual([
      'at',
      'event',
      'operator_arn',
      'reason',
      'run_id',
    ])
  })
})

describe('the audit sink and stop streams (QVR-256 slice 6)', () => {
  const logs = mockClient(CloudWatchLogsClient)
  beforeEach(() => {
    logs.reset()
    logs.on(CreateLogStreamCommand).resolves({})
    logs.on(PutLogEventsCommand).resolves({})
  })
  const sink = () =>
    createAuditSink({ client: new CloudWatchLogsClient({}), group: 'audit-group', now: () => 1 })

  it('writes a stop stream with an epoch and refuses the other shapes', async () => {
    await sink().write(`stop/${RUN_ID}/1800000000`, { event: 'stop.intent' })
    expect(logs.commandCalls(PutLogEventsCommand)).toHaveLength(1)
    for (const stream of [
      `stop/${RUN_ID}`,
      `stop/${RUN_ID}/soon`,
      `stop/${RUN_ID}/1/2`,
      'stop/other/1',
      `stops/${RUN_ID}/1`,
    ]) {
      await expect(sink().write(stream, { event: 'x' }), stream).rejects.toThrow(
        /audit stream name/,
      )
    }
    expect(logs.commandCalls(PutLogEventsCommand)).toHaveLength(1)
  })
})
