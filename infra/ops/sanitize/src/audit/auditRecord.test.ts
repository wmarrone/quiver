import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  CloudWatchLogsClient,
  CreateLogStreamCommand,
  PutLogEventsCommand,
  ResourceAlreadyExistsException,
} from '@aws-sdk/client-cloudwatch-logs'
import { mockClient } from 'aws-sdk-client-mock'
import { checkableColumns } from '../badValues/scan.js'
import { loadMap } from '../map/loadMap.js'
import { PHASES } from '../measure/progress.js'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  buildFetchOutcome,
  buildFetchPurpose,
  buildReapEvent,
  buildRunFinal,
  HASH_BUDGET,
  buildRunNotice,
  buildRunQuarantine,
  buildRunStart,
  splitQuarantine,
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

describe('reaper and notice lines', () => {
  it('lets the reaper emit only its three events', () => {
    expect(
      buildReapEvent({
        event: 'reap.delete',
        cloneId: 'quiver-sanitize-20261028-abcd1234',
        reason: 'task-missing',
      }).event,
    ).toBe('reap.delete')
    expect(
      buildReapEvent({
        event: 'reap.skip',
        cloneId: 'quiver-sanitize-20261028-abcd1234',
        reason: 'live',
      }).event,
    ).toBe('reap.skip')
    expect(
      buildReapEvent({
        event: 'task-stop',
        cloneId: 'quiver-sanitize-20261028-abcd1234',
        reason: 'hard-max',
      }).event,
    ).toBe('task-stop')
    expect(() =>
      buildReapEvent({
        event: 'run.start' as 'reap.delete',
        cloneId: 'quiver-sanitize-20261028-abcd1234',
        reason: 'no',
      }),
    ).toThrow(/cannot emit/)
    expect(() =>
      buildReapEvent({
        event: 'run.final' as 'reap.delete',
        cloneId: 'quiver-sanitize-20261028-abcd1234',
        reason: 'no',
      }),
    ).toThrow(/cannot emit/)
  })

  it('keeps one hundred hashes for every checkable column under 200 KB', () => {
    const loaded = loadMap(
      join(dirname(fileURLToPath(import.meta.url)), '../../classification-map.yaml'),
    )
    const columns = loaded.map.entries.flatMap((entry) =>
      entry.column === undefined
        ? []
        : [
            {
              table: entry.table,
              column: entry.column,
              dataType: 'datetime',
              columnType: 'datetime',
              characterMaximumLength: null,
              extra: '',
              nullable: true,
              columnKey: '',
            },
          ],
    )
    const checkable = checkableColumns(
      { columns, indexes: [], foreignKeys: [], triggers: [] },
      loaded.map.entries,
    )
    expect(checkable.length).toBeGreaterThan(10)
    const hashes = checkable.flatMap((column) =>
      Array.from({ length: 100 }, () => ({
        table: column.table,
        column: column.column,
        reason: 'dob_unreadable',
        hash: 'ab'.repeat(32),
      })),
    )
    const groups = splitQuarantine(hashes)
    expect(groups.flat()).toHaveLength(hashes.length)
    const line = buildRunFinal({
      ...final,
      quarantineCounts: checkable.map((column) => ({
        column: `${column.table}.${column.column}`,
        reason: 'dob_unreadable',
        rows: 100,
      })),
      quarantineHashes: groups[0],
    })
    expect(Buffer.byteLength(JSON.stringify(line))).toBeLessThan(200_000)
    const sample = (
      line.quarantine_hashes as { table: string; column: string; reason: string; hash: string }[]
    )[0]
    expect(sample?.table).toBeTruthy()
    expect(sample?.column).toBeTruthy()
    expect(sample?.reason).toBe('dob_unreadable')
    expect(sample?.hash).toHaveLength(64)
    for (const group of groups.slice(1)) {
      const extra = buildRunQuarantine(RUN_ID, group)
      expect(Buffer.byteLength(JSON.stringify(extra))).toBeLessThan(200_000)
      expect((extra.quarantine_hashes as { table: string; hash: string }[])[0]?.table).toBeTruthy()
      expect((extra.quarantine_hashes as { hash: string }[])[0]?.hash).toHaveLength(64)
    }
    expect(() =>
      buildRunFinal({
        ...final,
        quarantineHashes: [
          {
            table: 'patient',
            column: 'email',
            reason: 'dob_unreadable',
            hash: 'person@example.com'.padEnd(64, 'a'),
          },
        ],
      }),
    ).toThrow(/@/)
  })

  it('writes a high-share notice without a value', () => {
    const line = buildRunNotice({
      runId: RUN_ID,
      column: 'patient.date_of_birth',
      share: 0.02,
      reason: 'dob_unreadable',
      pepper: 'pepper-fixture-value',
    })
    expect(line.event).toBe('run.notice')
    expect(JSON.stringify(line)).not.toContain('pepper-fixture-value')
  })
})

describe('run.final timings (QVR-256 slice 2)', () => {
  const stamp = '2026-10-28T12:00:00.000Z'

  it('carries phase totals, the clone-ready mark, the watermark mark and the span', () => {
    const line = buildRunFinal({
      ...final,
      phaseTotals: { assign: { ms: 10, rows: 3 } },
      cloneReadyAt: stamp,
      writesStartAt: stamp,
      cloneReadyToFinalMs: 1234,
    })
    expect(line).toMatchObject({
      phase_totals: { assign: { ms: 10, rows: 3 } },
      clone_ready_at: stamp,
      writes_start_at: stamp,
      clone_ready_to_final_ms: 1234,
    })
    expect(buildRunFinal(final)).toMatchObject({
      phase_totals: {},
      clone_ready_at: null,
      writes_start_at: null,
      clone_ready_to_final_ms: null,
    })
  })

  it('refuses a phase outside the closed list, a bad number or a bad timestamp', () => {
    expect(() =>
      buildRunFinal({ ...final, phaseTotals: { 'patient.name': { ms: 1, rows: 1 } } }),
    ).toThrow('phase_totals key')
    expect(() => buildRunFinal({ ...final, phaseTotals: { assign: { ms: -1, rows: 1 } } })).toThrow(
      'phase_totals value',
    )
    expect(() =>
      buildRunFinal({ ...final, phaseTotals: { assign: { ms: 1, rows: Number.NaN } } }),
    ).toThrow('phase_totals value')
    expect(() => buildRunFinal({ ...final, cloneReadyAt: 'yesterday' })).toThrow('timestamp')
    expect(() => buildRunFinal({ ...final, writesStartAt: '2026-10-28' })).toThrow('timestamp')
    expect(() => buildRunFinal({ ...final, cloneReadyToFinalMs: -5 })).toThrow(
      'clone_ready_to_final_ms',
    )
    expect(() => buildRunFinal({ ...final, cloneReadyToFinalMs: Number.NaN })).toThrow(
      'clone_ready_to_final_ms',
    )
  })

  it('stays well inside the 200,000-byte event limit with every phase present and a full hash budget', () => {
    const every = Object.fromEntries(
      PHASES.map((phase) => [phase, { ms: 9_999_999_999, rows: 9_999_999_999 }]),
    )
    const timings = buildRunFinal({
      ...final,
      phaseTotals: every,
      cloneReadyAt: stamp,
      writesStartAt: stamp,
      cloneReadyToFinalMs: 9_999_999_999,
    })
    const withoutTimings = buildRunFinal(final)
    const added =
      Buffer.byteLength(JSON.stringify(timings)) - Buffer.byteLength(JSON.stringify(withoutTimings))
    expect(added).toBeLessThan(5_000)
    expect(HASH_BUDGET + Buffer.byteLength(JSON.stringify(timings)) + 20_000).toBeLessThan(200_000)
  })
})
