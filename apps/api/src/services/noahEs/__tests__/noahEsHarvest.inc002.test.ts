import express from 'express'
import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import { createNoahEsOperatorController } from '../../../controllers/noahEsController'
import { OrgIngestBusyError } from '../../cdr/ingestRunRegistry'
import { rejectOrgEhrBinding, requireNoahEsEhrSystem } from '@quiver/types'
import {
  parseNoahEsTimestamp,
  projectNoahEsStoredAction,
} from '../../../cdr/adapters/noahEs/noahEsActionProject'
import { pickKbMeasureToMove } from '../../cdr/noahEsKbMeasureMove'
import {
  NOAH_ES_CAPTURE_STRING_CAP_BYTES,
  capNoahEsPayload,
  hashNoahEsCapture,
} from '../noahEsCapturePayload'
import { readNoahEsChartDemographics } from '../noahEsPatientDemographics'
import {
  NOAH_ES_RETRY_AFTER_CAP_MS,
  noahEsHarvestExchange,
  noahEsHarvestIdempotencyKey,
  noahEsPatientSearchBody,
} from '../noahEsHarvestHttp'
import { NoahEsClientCredentialsRejected, NoahEsUpstreamError } from '../NoahEsApiClient'
import {
  NOAH_ES_CONSECUTIVE_FAILURE_CAP,
  emptyNoahEsHarvestCounts,
  runNoahEsBackfill,
  type NoahEsResourcePage,
} from '../noahEsHarvestLoop'

const PATIENT = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const ACTION = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const SESSION = 'cccccccc-cccc-cccc-cccc-cccccccccccc'

function chart(id: string, extra: Record<string, unknown> = {}) {
  return {
    patientId: id,
    firstName: 'Ada',
    lastName: 'Lovelace',
    birthDate: '1973-10-04T00:00:00',
    ...extra,
  }
}

describe('NOAH ES harvest paging', () => {
  it('sorts by LegacyPatientId and builds a deterministic idempotency key', () => {
    expect(noahEsPatientSearchBody()).toEqual({
      order: [{ columnName: 'Patient.LegacyPatientId', isDescending: false }],
    })
    const first = noahEsHarvestIdempotencyKey('abcdefghij1234567890abcd', 0)
    const again = noahEsHarvestIdempotencyKey('abcdefghij1234567890abcd', 0)
    expect(first).toBe(again)
    expect(first.length).toBeGreaterThanOrEqual(30)
    expect(first).not.toContain(String(Date.now()).slice(0, 6))
  })

  it('retries 429 and fails the run on a patient-list 403', async () => {
    const sleeps: number[] = []
    let calls = 0
    const ok = await noahEsHarvestExchange({
      credentialsOnForbidden: true,
      sleep: async (ms) => {
        sleeps.push(ms)
      },
      send: async () => {
        calls++
        if (calls === 1) {
          return new Response('{}', { status: 429, headers: { 'retry-after': '2' } })
        }
        return new Response(JSON.stringify({ items: [{ patientId: PATIENT }] }), { status: 200 })
      },
    })
    expect(ok.kind).toBe('ok')
    expect(sleeps).toEqual([2000])

    await expect(
      noahEsHarvestExchange({
        credentialsOnForbidden: true,
        send: async () => new Response('{}', { status: 403 }),
      }),
    ).rejects.toBeInstanceOf(NoahEsClientCredentialsRejected)
  })

  it('stops patient pages on a short page and session pages only when nothing new arrives', async () => {
    const keys: string[] = []
    const sessionSkips: number[] = []
    const gotActions: string[] = []
    const result = await runNoahEsBackfill({
      pageSize: 2,
      runSlug: 'runslugrunslugrunslug12',
      grantedDataTypes: new Set([1]),
      idempotencyKey: (skip) => {
        const key = noahEsHarvestIdempotencyKey('runslugrunslugrunslug12', skip)
        keys.push(key)
        return key
      },
      searchPatients: async (skip) => {
        if (skip === 0) return [chart(PATIENT), chart('dddddddd-dddd-dddd-dddd-dddddddddddd')]
        return [chart('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee')]
      },
      listSessions: async (_patientId, skip) => {
        sessionSkips.push(skip)
        if (skip === 0) return { kind: 'ok', items: [{ sessionId: SESSION }] }
        return { kind: 'ok', items: [] }
      },
      listActions: async () => ({ kind: 'ok', items: [{ actionId: ACTION, dataTypeCode: 1 }] }),
      getAction: async (_patient, _session, actionId) => {
        gotActions.push(actionId)
        return { kind: 'ok', body: { actionId } }
      },
      onPatient: async () => ({ kind: 'actions', match: 'created' }),
      onAction: async () => 'capture_only',
      throwIfAborted: () => undefined,
      heartbeat: async () => undefined,
    })
    expect(result.status).toBe('succeeded')
    expect(result.counts.patientsCreated).toBe(3)
    expect(keys).toEqual([
      noahEsHarvestIdempotencyKey('runslugrunslugrunslug12', 0),
      noahEsHarvestIdempotencyKey('runslugrunslugrunslug12', 2),
    ])
    expect(sessionSkips).toContain(0)
    expect(gotActions).toEqual([ACTION, ACTION, ACTION])
  })

  it('does not abort on one repeated patient id', async () => {
    let calls = 0
    const result = await runNoahEsBackfill({
      pageSize: 1,
      runSlug: 'runslugrunslugrunslug12',
      grantedDataTypes: new Set([1]),
      idempotencyKey: (skip) => noahEsHarvestIdempotencyKey('runslugrunslugrunslug12', skip),
      searchPatients: async () => {
        calls++
        if (calls === 1) return [chart(PATIENT)]
        if (calls === 2) return [chart(PATIENT)]
        return []
      },
      listSessions: async () => ({ kind: 'ok', items: [] }),
      listActions: async () => ({ kind: 'ok', items: [] }),
      getAction: async () => ({ kind: 'ok', body: {} }),
      onPatient: async () => ({ kind: 'actions', match: 'guid' }),
      onAction: async () => 'capture_only',
      throwIfAborted: () => undefined,
      heartbeat: async () => undefined,
    })
    expect(result.counts.patientsMatchedByGuid).toBe(1)
    expect(result.status).toBe('succeeded')
  })

  it('counts a forbidden action and continues, and fails after consecutive unread charts', async () => {
    const counts = emptyNoahEsHarvestCounts()
    const forbidden = await runNoahEsBackfill({
      pageSize: 10,
      runSlug: 'runslugrunslugrunslug12',
      grantedDataTypes: new Set([1]),
      idempotencyKey: (skip) => noahEsHarvestIdempotencyKey('runslugrunslugrunslug12', skip),
      counts,
      searchPatients: async () => [chart(PATIENT)],
      listSessions: async () => ({ kind: 'ok', items: [{ sessionId: SESSION }] }),
      listActions: async () => ({
        kind: 'ok',
        items: [
          { actionId: ACTION, dataTypeCode: 256 },
          { actionId: 'ffffffff-ffff-ffff-ffff-ffffffffffff', dataTypeCode: 1 },
        ],
      }),
      getAction: async () => ({ kind: 'forbidden' }),
      onPatient: async () => ({ kind: 'actions', match: 'name' }),
      onAction: async () => 'measure',
      throwIfAborted: () => undefined,
      heartbeat: async () => undefined,
    })
    expect(forbidden.status).toBe('succeeded')
    expect(forbidden.counts.actionsSkippedDenied).toBe(1)
    expect(forbidden.counts.actionsForbidden).toBe(1)
    expect(forbidden.counts.measuresWritten).toBe(0)

    const failed = await runNoahEsBackfill({
      pageSize: 10,
      runSlug: 'runslugrunslugrunslug12',
      grantedDataTypes: new Set([1]),
      idempotencyKey: (skip) => noahEsHarvestIdempotencyKey('runslugrunslugrunslug12', skip),
      searchPatients: async () => Array.from({ length: 6 }, () => ({ firstName: 'no-id' })),
      listSessions: async () => ({ kind: 'ok', items: [] }),
      listActions: async () => ({ kind: 'ok', items: [] }),
      getAction: async () => ({ kind: 'ok', body: {} }),
      onPatient: async () => ({ kind: 'actions', match: 'created' }),
      onAction: async () => 'capture_only',
      throwIfAborted: () => undefined,
      heartbeat: async () => undefined,
    })
    expect(failed.status).toBe('failed')
    expect(failed.counts.patientsFailed).toBe(NOAH_ES_CONSECUTIVE_FAILURE_CAP)
  })

  it('does not clear the failure streak on an ambiguous patient or a forbidden action list', async () => {
    const pages: unknown[][] = [
      ...Array.from({ length: 4 }, () => [{ firstName: 'no-id' }]),
      [chart(PATIENT)],
      [{ firstName: 'no-id' }],
    ]
    let index = 0
    const result = await runNoahEsBackfill({
      pageSize: 1,
      runSlug: 'runslugrunslugrunslug12',
      grantedDataTypes: new Set([1]),
      idempotencyKey: (skip) => noahEsHarvestIdempotencyKey('runslugrunslugrunslug12', skip),
      searchPatients: async () => pages[index++] ?? [],
      listSessions: async () => ({ kind: 'forbidden' }) satisfies NoahEsResourcePage,
      listActions: async () => ({ kind: 'ok', items: [] }),
      getAction: async () => ({ kind: 'ok', body: {} }),
      onPatient: async () => ({ kind: 'ambiguous' }),
      onAction: async () => 'capture_only',
      throwIfAborted: () => undefined,
      heartbeat: async () => undefined,
    })
    expect(result.status).toBe('failed')
    expect(result.counts.patientsAmbiguous).toBe(1)
    expect(result.counts.patientsFailed).toBe(NOAH_ES_CONSECUTIVE_FAILURE_CAP)
  })

  it('fails the run when the patient list rejects credentials', async () => {
    const result = await runNoahEsBackfill({
      pageSize: 10,
      runSlug: 'runslugrunslugrunslug12',
      grantedDataTypes: new Set([1]),
      idempotencyKey: (skip) => noahEsHarvestIdempotencyKey('runslugrunslugrunslug12', skip),
      searchPatients: async () => {
        throw new NoahEsClientCredentialsRejected()
      },
      listSessions: async () => ({ kind: 'ok', items: [] }),
      listActions: async () => ({ kind: 'ok', items: [] }),
      getAction: async () => ({ kind: 'ok', body: {} }),
      onPatient: async () => ({ kind: 'actions', match: 'created' }),
      onAction: async () => 'measure',
      throwIfAborted: () => undefined,
      heartbeat: async () => undefined,
    })
    expect(result.status).toBe('failed')
    expect(result.counts.credentialsRejected).toBe(true)
    expect(result.counts.stopReason).toBe('credentials_rejected')
  })

  it('retries a dropped connection and caps Retry-After', async () => {
    const sleeps: number[] = []
    let calls = 0
    const ok = await noahEsHarvestExchange({
      credentialsOnForbidden: false,
      sleep: async (ms) => {
        sleeps.push(ms)
      },
      send: async () => {
        calls++
        if (calls === 1) throw new NoahEsUpstreamError(null)
        return new Response(JSON.stringify({ items: [] }), { status: 200 })
      },
    })
    expect(ok.kind).toBe('ok')
    expect(sleeps).toEqual([500])

    const capped: number[] = []
    let slow = 0
    await noahEsHarvestExchange({
      credentialsOnForbidden: false,
      sleep: async (ms) => {
        capped.push(ms)
      },
      send: async () => {
        slow++
        if (slow === 1) {
          return new Response('{}', { status: 429, headers: { 'retry-after': '3600' } })
        }
        return new Response('{}', { status: 200 })
      },
    })
    expect(capped).toEqual([NOAH_ES_RETRY_AFTER_CAP_MS])
  })

  it('records a missing action id and does not list sessions for the next patient', async () => {
    const other = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'
    const sessionPatients: string[] = []
    const listed: string[] = []
    const written: string[] = []
    const result = await runNoahEsBackfill({
      pageSize: 10,
      runSlug: 'runslugrunslugrunslug12',
      grantedDataTypes: new Set([1]),
      idempotencyKey: (skip) => noahEsHarvestIdempotencyKey('runslugrunslugrunslug12', skip),
      searchPatients: async () => [chart(PATIENT), chart(other)],
      listSessions: async (patientId, skip) => {
        if (skip === 0) sessionPatients.push(patientId)
        if (skip > 0) return { kind: 'ok', items: [] }
        return {
          kind: 'ok',
          items: [{ sessionId: SESSION }, { sessionId: 'dddddddd-dddd-dddd-dddd-dddddddddddd' }],
        }
      },
      listActions: async (_patient, sessionId) => {
        listed.push(sessionId)
        return {
          kind: 'ok',
          items: [{ note: 'no-id' }, { actionId: ACTION, dataTypeCode: 1 }],
        }
      },
      getAction: async () => ({ kind: 'ok', body: { ignored: true } }),
      onPatient: async () => ({ kind: 'actions', match: 'created' }),
      onAction: async (_patientId, actionId) => {
        written.push(actionId)
        return 'capture_only'
      },
      throwIfAborted: () => undefined,
      heartbeat: async () => undefined,
    })
    expect(result.counts.actionIdMissing).toBe(true)
    expect(sessionPatients).toEqual([PATIENT])
    expect(listed).toEqual([SESSION])
    expect(written).toEqual([ACTION])
    expect(result.status).toBe('succeeded')
    expect(result.counts.patientsFailed).toBe(0)
  })

  it('lets a readable chart clear the streak after a missing action id', async () => {
    const steps: Array<'missing' | 'fail' | 'ok'> = [
      'missing',
      'fail',
      'ok',
      'fail',
      'ok',
      'fail',
      'ok',
      'fail',
      'ok',
      'fail',
    ]
    const charts = steps.map((_, index) =>
      chart(`aaaaaaaa-aaaa-aaaa-aaaa-${String(index).padStart(12, '0')}`),
    )
    let patientIndex = 0
    const result = await runNoahEsBackfill({
      pageSize: 20,
      runSlug: 'runslugrunslugrunslug12',
      grantedDataTypes: new Set([1]),
      idempotencyKey: (skip) => noahEsHarvestIdempotencyKey('runslugrunslugrunslug12', skip),
      searchPatients: async () => charts,
      listSessions: async () => ({ kind: 'ok', items: [{ sessionId: SESSION }] }),
      listActions: async () => ({ kind: 'ok', items: [{ note: 'no-id' }] }),
      getAction: async () => ({ kind: 'ok', body: {} }),
      onPatient: async () => {
        const step = steps[patientIndex++]
        return step === 'fail' ? { kind: 'failed' } : { kind: 'actions', match: 'created' }
      },
      onAction: async () => 'capture_only',
      throwIfAborted: () => undefined,
      heartbeat: async () => undefined,
    })
    expect(result.counts.actionIdMissing).toBe(true)
    expect(result.counts.patientsFailed).toBe(5)
    expect(result.counts.patientsSeen).toBe(steps.length)
    expect(result.status).toBe('partial')
    expect(result.counts.stopReason).toBeNull()
  })

  it('counts a failed action list as a patient failure and finishes partial', async () => {
    const other = 'dddddddd-dddd-dddd-dddd-dddddddddddd'
    const result = await runNoahEsBackfill({
      pageSize: 10,
      runSlug: 'runslugrunslugrunslug12',
      grantedDataTypes: new Set([1]),
      idempotencyKey: (skip) => noahEsHarvestIdempotencyKey('runslugrunslugrunslug12', skip),
      searchPatients: async () => [chart(PATIENT), chart(other)],
      listSessions: async (patientId) =>
        patientId === PATIENT ? { kind: 'failed' } : { kind: 'ok', items: [] },
      listActions: async () => ({ kind: 'ok', items: [] }),
      getAction: async () => ({ kind: 'ok', body: {} }),
      onPatient: async () => ({ kind: 'actions', match: 'guid' }),
      onAction: async () => 'measure',
      throwIfAborted: () => undefined,
      heartbeat: async () => undefined,
    })
    expect(result.status).toBe('partial')
    expect(result.counts.patientsFailed).toBe(1)
    expect(result.counts.patientsSeen).toBe(2)
  })

  it('counts a failed capture as failed and a failed measure write on its own', async () => {
    const failed = await runNoahEsBackfill({
      pageSize: 10,
      runSlug: 'runslugrunslugrunslug12',
      grantedDataTypes: new Set([1]),
      idempotencyKey: (skip) => noahEsHarvestIdempotencyKey('runslugrunslugrunslug12', skip),
      searchPatients: async () => [chart(PATIENT)],
      listSessions: async () => ({ kind: 'ok', items: [{ sessionId: SESSION }] }),
      listActions: async () => ({ kind: 'ok', items: [{ actionId: ACTION, dataTypeCode: 1 }] }),
      getAction: async () => ({ kind: 'ok', body: { actionId: ACTION } }),
      onPatient: async () => ({ kind: 'actions', match: 'created' }),
      onAction: async () => 'failed',
      throwIfAborted: () => undefined,
      heartbeat: async () => undefined,
    })
    expect(failed.counts.actionsFailed).toBe(1)
    expect(failed.counts.actionsCaptured).toBe(0)
    expect(failed.counts.actionsCaptureOnly).toBe(0)
    expect(failed.counts.patientsFailed).toBe(1)
    expect(failed.status).toBe('failed')

    const measureFailed = await runNoahEsBackfill({
      pageSize: 10,
      runSlug: 'runslugrunslugrunslug12',
      grantedDataTypes: new Set([1]),
      idempotencyKey: (skip) => noahEsHarvestIdempotencyKey('runslugrunslugrunslug12', skip),
      searchPatients: async () => [chart(PATIENT)],
      listSessions: async () => ({ kind: 'ok', items: [{ sessionId: SESSION }] }),
      listActions: async () => ({ kind: 'ok', items: [{ actionId: ACTION, dataTypeCode: 1 }] }),
      getAction: async () => ({ kind: 'ok', body: { actionId: ACTION } }),
      onPatient: async () => ({ kind: 'actions', match: 'created' }),
      onAction: async () => 'measure_failed',
      throwIfAborted: () => undefined,
      heartbeat: async () => undefined,
    })
    expect(measureFailed.counts.measuresFailed).toBe(1)
    expect(measureFailed.counts.actionsCaptured).toBe(1)
    expect(measureFailed.counts.actionsCaptureOnly).toBe(0)
    expect(measureFailed.counts.patientsFailed).toBe(0)
    expect(measureFailed.status).toBe('succeeded')
  })

  it('fails the run when an action GET rejects credentials', async () => {
    const result = await runNoahEsBackfill({
      pageSize: 10,
      runSlug: 'runslugrunslugrunslug12',
      grantedDataTypes: new Set([1]),
      idempotencyKey: (skip) => noahEsHarvestIdempotencyKey('runslugrunslugrunslug12', skip),
      searchPatients: async () => [chart(PATIENT)],
      listSessions: async () => ({ kind: 'ok', items: [{ sessionId: SESSION }] }),
      listActions: async () => ({ kind: 'ok', items: [{ actionId: ACTION, dataTypeCode: 1 }] }),
      getAction: async () => {
        throw new NoahEsClientCredentialsRejected()
      },
      onPatient: async () => ({ kind: 'actions', match: 'created' }),
      onAction: async () => 'measure',
      throwIfAborted: () => undefined,
      heartbeat: async () => undefined,
    })
    expect(result.status).toBe('failed')
    expect(result.counts.credentialsRejected).toBe(true)
    expect(result.counts.stopReason).toBe('credentials_rejected')
    expect(result.counts.actionsCaptured).toBe(0)
  })
})

describe('NOAH ES capture and projection', () => {
  it('omits an oversized string before hashing and leaves SSN in the stored chart', () => {
    const photo = 'x'.repeat(NOAH_ES_CAPTURE_STRING_CAP_BYTES + 1)
    const capped = capNoahEsPayload({
      patientId: PATIENT,
      ssnumber: '000-00-0000',
      photo,
      nested: { fitting: photo },
    })
    expect(capped.omittedPaths).toEqual(['photo', 'nested.fitting'])
    expect(capped.value).toMatchObject({ ssnumber: '000-00-0000', photo: null })
    const hashed = hashNoahEsCapture(capped.value)
    expect(hashed.hex).toBe(hashNoahEsCapture(capped.value).hex)
    expect(hashed.hex).not.toBe(
      hashNoahEsCapture({ patientId: PATIENT, ssnumber: '000-00-0000', photo }).hex,
    )
    const demographics = readNoahEsChartDemographics({
      firstName: 'Ada',
      ssnumber: '000-00-0000',
      homePhone: '1'.repeat(21),
      birthDate: '1973-10-04T00:00:00',
    })
    expect(demographics.patch).not.toHaveProperty('ssnumber')
    expect(demographics.patch.dateOfBirth).toBe('1973-10-04')
    expect(demographics.skippedFields).toContain('phone')
  })

  it('projects a HIMSA audiogram and leaves a journal as capture-only', () => {
    const xml = Buffer.from(
      `<?xml version="1.0" encoding="utf-8"?><HIMSAAudiometricStandard xmlns="http://www.himsa.com/Measurement/Audiogram" Version="500"><ToneThresholdAudiogram><EarSide>Right</EarSide><TonePoints><StimulusFrequency>1000</StimulusFrequency><StimulusLevel>40</StimulusLevel></TonePoints></ToneThresholdAudiogram></HIMSAAudiometricStandard>`,
      'utf8',
    ).toString('base64')
    const projected = projectNoahEsStoredAction({
      actionId: ACTION,
      dataTypeCode: 1,
      actionDate: '2024-01-02T00:00:00Z',
      description: 'Audiogram',
      data: { legacyData: { base64EncodedData: xml } },
      privateBlob: 'kept-in-capture',
    })
    expect(projected.kind).toBe('measure')
    const journal = projectNoahEsStoredAction({
      actionId: ACTION,
      dataTypeCode: 256,
      description: 'Journal',
      data: {
        legacyData: {
          base64EncodedData: Buffer.from('<Journal>note</Journal>', 'utf8').toString('base64'),
        },
      },
    })
    expect(journal.kind).toBe('capture_only')
  })

  it('moves a KB row onto the action when the ES time is UTC and the KB time is hours earlier', () => {
    const data = { ears: [{ earSide: 'right' }] }
    const kb = {
      noahSource: 'noah_kb_export',
      observedAt: new Date('2024-06-01T14:00:00.000Z'),
      data,
      ehrId: 'noah-kb:abc',
    }
    const picked = pickKbMeasureToMove([kb], {
      observedAt: new Date('2024-06-01T20:00:00.000Z'),
      data,
    })
    expect(picked?.ehrId).toBe('noah-kb:abc')
    const adopted = pickKbMeasureToMove(
      [{ ...kb, ehrId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' }],
      { observedAt: kb.observedAt!, data },
    )
    expect(adopted).toBeNull()
  })

  it('reads an offset-less ES action timestamp as UTC', () => {
    expect(parseNoahEsTimestamp('2024-01-02T15:04:05')?.toISOString()).toBe(
      '2024-01-02T15:04:05.000Z',
    )
    expect(parseNoahEsTimestamp('2024-01-02T15:04:05Z')?.toISOString()).toBe(
      '2024-01-02T15:04:05.000Z',
    )
    expect(parseNoahEsTimestamp('2024-01-02T15:04:05-05:00')?.toISOString()).toBe(
      '2024-01-02T20:04:05.000Z',
    )
  })

  it('rejects noah_es as an organization EHR binding and keeps it in the catalog', () => {
    expect(requireNoahEsEhrSystem().code).toBe(5)
    expect(rejectOrgEhrBinding(5, null)).toBe('noah_es is not an organization EHR binding')
    expect(rejectOrgEhrBinding(1, '1333')).toBeNull()
  })
})

describe('NOAH ES harvest launch', () => {
  it('starts through the attended org lease', async () => {
    const launch = vi.fn(async () => ({ slug: 'harvest-slug' }))
    vi.resetModules()
    vi.doMock('../../cdr/orgIngestLease', () => ({
      launchAttendedIngestWork: launch,
      LostOrgIngestLeaseError: class LostOrgIngestLeaseError extends Error {},
    }))
    const { NoahEsHarvestService } = await import('../NoahEsHarvestService.js')
    const service = new NoahEsHarvestService({
      dataSource: {
        getRepository: () => ({
          create: (row: unknown) => row,
          save: async (row: unknown) => row,
        }),
      } as never,
      api: {} as never,
      connections: {
        assertHarvestAllowed: async () => ({ orgId: 2 }),
      } as never,
    })
    const started = await service.start('acme', 7)
    expect(started.runSlug).toBe('harvest-slug')
    expect(launch).toHaveBeenCalledOnce()
    vi.doUnmock('../../cdr/orgIngestLease')
  })

  it('returns 409 when the practice lease is already held', async () => {
    const controller = createNoahEsOperatorController(
      {} as never,
      {
        start: async () => {
          throw new OrgIngestBusyError(2)
        },
        latestSummary: async () => null,
      } as never,
    )
    const app = express()
    app.use((req, _res, next) => {
      req.principal = { homeUserId: 4 } as never
      next()
    })
    app.post('/harvest', controller.harvest)
    const res = await request(app).post('/harvest')
    expect(res.status).toBe(409)
    expect(JSON.stringify(res.body)).not.toMatch(/patientId|ssnumber/i)
  })
})
