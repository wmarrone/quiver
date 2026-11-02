import {
  CloudWatchLogsClient,
  CreateLogStreamCommand,
  PutLogEventsCommand,
  ResourceAlreadyExistsException,
} from '@aws-sdk/client-cloudwatch-logs'
import { mockClient } from 'aws-sdk-client-mock'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  buildFetchOutcome,
  buildFetchPurpose,
  buildRunFinal,
  buildRunStart,
  createAuditSink,
  type RunFinalInput,
} from './auditRecord.js'

const RUN_ID = '20261028-abcd1234'

const start = {
  runId: RUN_ID,
  operatorArn: 'arn:aws:iam::1:role/sanitize-operator',
  asOf: '2026-10-28T00:00:00.000Z',
  mapVersion: 3,
  mapSha256: 'a'.repeat(64),
  sanitizerCommit: 'b'.repeat(40),
  censusEdition: '2020',
  censusSha256: 'c'.repeat(64),
  stopAfter: null,
  pepper: 'pepper-fixture-value',
}

const final: RunFinalInput = {
  ...start,
  outcome: 'success',
  cloneKind: 'clone',
  smoke: 'pass',
  jsonWalkMs: 12,
  packKey: `packs/${RUN_ID}.sql.gz`,
  packSha256: 'd'.repeat(64),
  teardown: 'ok',
}

describe('audit record lines (QVR-121 B2)', () => {
  it('builds a start line with the run identity and no pack fields', () => {
    const line = buildRunStart(start)
    expect(line).toMatchObject({ event: 'run.start', run_id: RUN_ID, stop_after: null })
    expect(line).not.toHaveProperty('pack_sha256')
  })

  it('builds a final line that carries the outcome, teardown and pack hash', () => {
    expect(
      buildRunFinal({ ...final, outcome: 'failed', packSha256: null, teardown: 'failed' }),
    ).toMatchObject({
      event: 'run.final',
      outcome: 'failed',
      teardown: 'failed',
      pack_sha256: null,
      clone_id: `quiver-sanitize-${RUN_ID}`,
    })
  })

  it('rejects a malformed run id, hash or commit', () => {
    expect(() => buildRunStart({ ...start, runId: 'nope' })).toThrow('run_id')
    expect(() => buildRunStart({ ...start, mapSha256: 'xyz' })).toThrow('64 hex')
    expect(() => buildRunStart({ ...start, censusSha256: 'xyz' })).toThrow('64 hex')
    expect(() => buildRunStart({ ...start, sanitizerCommit: 'abc' })).toThrow('40 hex')
    expect(() => buildRunFinal({ ...final, jsonWalkMs: -1 })).toThrow('json_walk_ms')
    expect(() => buildRunFinal({ ...final, jsonWalkMs: Number.NaN })).toThrow('json_walk_ms')
  })

  it('refuses a line that carries the pepper or an at sign outside the operator ARN', () => {
    expect(() => buildRunStart({ ...start, censusEdition: start.pepper })).toThrow('pepper')
    expect(() => buildRunStart({ ...start, censusEdition: 'a@b' })).toThrow('contains @')
    expect(() => buildRunFinal({ ...final, packKey: 'x@y' })).toThrow('contains @')
    expect(
      buildRunStart({ ...start, operatorArn: 'arn:aws:sts::1:assumed-role/op/a@b' }),
    ).toBeDefined()
  })

  it('builds the purpose record with a UTC time and checks the purpose', () => {
    const line = buildFetchPurpose({
      runId: RUN_ID,
      operatorArn: start.operatorArn,
      purpose: 'QA walk of the audiology report',
      nowMs: Date.UTC(2026, 9, 29, 12, 0, 0),
    })
    expect(line).toMatchObject({ event: 'fetch.purpose', at: '2026-10-29T12:00:00.000Z' })
    expect(() =>
      buildFetchPurpose({
        runId: RUN_ID,
        operatorArn: start.operatorArn,
        purpose: 'mail me a@b.co',
      }),
    ).toThrow('email')
    expect(() =>
      buildFetchPurpose({ runId: 'bad', operatorArn: start.operatorArn, purpose: 'ok' }),
    ).toThrow('run_id')
    const stamped = buildFetchPurpose({
      runId: RUN_ID,
      operatorArn: start.operatorArn,
      purpose: 'ok',
    })
    expect(typeof stamped.at).toBe('string')
  })

  it('builds the outcome record for a download, a refusal and a failure', () => {
    for (const outcome of ['downloaded', 'refused', 'failed'] as const) {
      expect(
        buildFetchOutcome({
          runId: RUN_ID,
          operatorArn: start.operatorArn,
          outcome,
          reason: outcome === 'downloaded' ? null : 'hash mismatch',
          packSha256: null,
          nowMs: 0,
        }),
      ).toMatchObject({ event: 'fetch.outcome', outcome, at: '1970-01-01T00:00:00.000Z' })
    }
    expect(() =>
      buildFetchOutcome({
        runId: 'bad',
        operatorArn: 'x',
        outcome: 'failed',
        reason: null,
        packSha256: null,
      }),
    ).toThrow('run_id')
    const stamped = buildFetchOutcome({
      runId: RUN_ID,
      operatorArn: start.operatorArn,
      outcome: 'failed',
      reason: null,
      packSha256: null,
    })
    expect(typeof stamped.at).toBe('string')
  })
})

describe('audit sink on CloudWatch Logs (QVR-121 B2)', () => {
  const logs = mockClient(CloudWatchLogsClient)
  beforeEach(() => {
    logs.reset()
    logs.on(CreateLogStreamCommand).resolves({})
    logs.on(PutLogEventsCommand).resolves({})
  })

  function sink() {
    return createAuditSink({
      client: new CloudWatchLogsClient({}),
      group: 'audit-group',
      now: () => 42,
    })
  }

  it('creates the stream once and writes one JSON event per line', async () => {
    const audit = sink()
    await audit.write(`run/${RUN_ID}`, { event: 'run.start' })
    await audit.write(`run/${RUN_ID}`, { event: 'run.final' })
    expect(logs.commandCalls(CreateLogStreamCommand)).toHaveLength(1)
    const puts = logs.commandCalls(PutLogEventsCommand)
    expect(puts).toHaveLength(2)
    expect(puts[0]?.args[0].input).toMatchObject({
      logGroupName: 'audit-group',
      logStreamName: `run/${RUN_ID}`,
      logEvents: [{ timestamp: 42, message: '{"event":"run.start"}' }],
    })
  })

  it('accepts a stream that already exists', async () => {
    logs
      .on(CreateLogStreamCommand)
      .rejects(new ResourceAlreadyExistsException({ message: 'exists', $metadata: {} }))
    await sink().write(`fetch/${RUN_ID}/1`, { event: 'fetch.purpose' })
    expect(logs.commandCalls(PutLogEventsCommand)).toHaveLength(1)
  })

  it('fails closed when the stream cannot be created or the event cannot be written', async () => {
    logs.on(CreateLogStreamCommand).rejects(new Error('AccessDenied'))
    await expect(sink().write(`run/${RUN_ID}`, {})).rejects.toThrow('AccessDenied')
    expect(logs.commandCalls(PutLogEventsCommand)).toHaveLength(0)
    logs.on(CreateLogStreamCommand).resolves({})
    logs.on(PutLogEventsCommand).rejects(new Error('Throttled'))
    await expect(sink().write(`run/${RUN_ID}`, {})).rejects.toThrow('Throttled')
  })

  it('writes only to run/<id> and fetch/<id> streams', async () => {
    for (const stream of ['audit', 'run/', 'other/20261028-abcd1234', `run/${RUN_ID}/x`]) {
      await expect(sink().write(stream, {})).rejects.toThrow('stream name')
    }
    expect(logs.commandCalls(CreateLogStreamCommand)).toHaveLength(0)
  })

  it('stamps the event with the clock when none is injected', async () => {
    const audit = createAuditSink({ client: new CloudWatchLogsClient({}), group: 'audit-group' })
    await audit.write(`run/${RUN_ID}`, {})
    const stamp = logs.commandCalls(PutLogEventsCommand)[0]?.args[0].input.logEvents?.[0]?.timestamp
    expect(stamp).toBeGreaterThan(1_700_000_000_000)
  })
})
