import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cdrPatientDetailResponseSchema,
  NOAH_ES_CONTROL_PATIENT_MANAGEMENT,
  noahDeletedListQuerySchema,
} from '@quiver/types'
import { redactDetails } from '../../audit/AuditLogWriter'
import {
  activePatientSql,
  isActivePatient,
  isNoahOnlyPatient,
  noahLinkActiveSql,
  noahOnlyPatientColumnSql,
  noahOnlyPatientSql,
  noahRetiredPatientColumnSql,
  noahRetiredPatientSql,
  NOAH_ES_EHR_CODE,
  resolveChartPatient,
} from '../../cdr/activePatient'
import { listNoahDeletedRows, resetUnclockedActionLog } from '../../cdr/noahDeletedRead'
import { activeMeasureSql } from '../../cdr/activeMeasure'
import {
  noteNoahEsDeprecationHeaders,
  NOAH_ES_API_ROUTES,
  resetNoahEsDeprecationDedupe,
} from '../noahEsDeprecationHeaders'
import { handleNoahEsFieldRequirements } from '../noahEsFieldRequirements'
import {
  applyActionDeleted,
  applyPatientDeleted,
  applyPatientMerged,
  logNoahEsGuidReuse,
  logNoahEsMergeDisagreement,
  noticeIsStrictlyNewer,
  readDeletedGuidTombstone,
  stampNoahPatientGuid,
} from '../noahEsLifecycleWriter'
import type { DataSource } from 'typeorm'
import { noahEsEventPatientLookupSql } from '../noahEsEventPatientLookup'
import { handleNoahEsPatientMerged } from '../noahEsPatientMerged'
import {
  parseMergeSurvivorGuid,
  parseNoahReferenceIds,
  parseNoahTransmission,
} from '../noahEsReferenceIds'
import { normalizeEvent } from '../NoahEsWebhookService'
import patientMergedFixture from './fixtures/patient-merged.json'
import type { NoahEsEvent } from '../../../entities/NoahEsEvent'

function headers(deprecated: string | null, sunset: string | null, status = 200) {
  return {
    status,
    headers: {
      get(name: string): string | null {
        if (name === 'Noah-Deprecated') return deprecated
        if (name === 'Noah-Sunset-Date') return sunset
        return null
      },
    },
  }
}

describe('Noah ES deprecation headers', () => {
  beforeEach(() => {
    resetNoahEsDeprecationDedupe()
    vi.restoreAllMocks()
  })

  it('logs a stable phrase once and does not repeat an identical pair', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const parse = vi.spyOn(Date, 'parse')
    const response = headers('true', '2027-01-01')
    noteNoahEsDeprecationHeaders(response, { target: 'qa', route: 'patients' })
    noteNoahEsDeprecationHeaders(response, { target: 'qa', route: 'patients' })
    expect(error).toHaveBeenCalledTimes(1)
    const line = String(error.mock.calls[0]?.[0])
    expect(line).toContain('[noah-es] api deprecated')
    expect(line).not.toMatch(/https?:\/\//)
    expect(line).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/)
    expect(parse).not.toHaveBeenCalled()
  })

  it('logs rejected for a header that fails the character rule and not the raw value', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    noteNoahEsDeprecationHeaders(headers('<script>', 'not a date!'), {
      target: 'us',
      route: 'actions',
    })
    const line = String(error.mock.calls[0]?.[0])
    expect(line).toContain('deprecated=rejected')
    expect(line).toContain('sunset=rejected')
    expect(line).not.toContain('<script>')
    expect(line).not.toContain('not a date!')
  })

  it('evicts the oldest pair once 64 keys are stored', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    for (let i = 0; i < 64; i += 1) {
      noteNoahEsDeprecationHeaders(headers('yes', `s${i}`), { target: 'qa', route: 'sessions' })
    }
    expect(error).toHaveBeenCalledTimes(64)
    noteNoahEsDeprecationHeaders(headers('yes', 's0'), { target: 'qa', route: 'sessions' })
    expect(error).toHaveBeenCalledTimes(64)
    noteNoahEsDeprecationHeaders(headers('yes', 'fresh'), { target: 'qa', route: 'sessions' })
    expect(error).toHaveBeenCalledTimes(65)
    noteNoahEsDeprecationHeaders(headers('yes', 's0'), { target: 'qa', route: 'sessions' })
    expect(error).toHaveBeenCalledTimes(66)
  })

  it('rejects a target that is not qa or us', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    noteNoahEsDeprecationHeaders(headers('yes', null), { target: 'eu', route: 'patients' })
    expect(String(error.mock.calls[0]?.[0])).toContain('target=rejected')
  })

  it('ignores a response with no deprecation headers and a blank value', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    noteNoahEsDeprecationHeaders(headers(null, null), { target: 'qa', route: 'patients' })
    noteNoahEsDeprecationHeaders(headers('   ', ''), { target: 'us', route: 'actions' })
    noteNoahEsDeprecationHeaders(headers(null, '2027-01-01'), {
      target: 'qa',
      route: 'event-resource',
    })
    expect(error).toHaveBeenCalledTimes(1)
    expect(String(error.mock.calls[0]?.[0])).toContain('deprecated=')
    expect(String(error.mock.calls[0]?.[0])).toContain('sunset=2027-01-01')
  })
})

describe('Noah ES API route seam', () => {
  it('keeps the route union closed and keeps the token POST off the seam', () => {
    expect([...NOAH_ES_API_ROUTES]).toEqual([
      'app-connection',
      'patients',
      'sessions',
      'actions',
      'event-subscription',
      'event-resource',
    ])
    const fromPackage = path.resolve('src/services/noahEs/NoahEsApiClient.ts')
    const fromRepo = path.resolve('apps/api/src/services/noahEs/NoahEsApiClient.ts')
    const src = readFileSync(existsSync(fromPackage) ? fromPackage : fromRepo, 'utf8')
    const tokenStart = src.indexOf('const response = await himsaTransport(tokenUrl.toString()')
    const seam = src.indexOf('async function himsaFetch')
    expect(tokenStart).toBeGreaterThan(-1)
    expect(src.slice(tokenStart, seam)).not.toContain('himsaFetch')
    expect(src.slice(seam)).toContain('noteNoahEsDeprecationHeaders')
    expect(NOAH_ES_CONTROL_PATIENT_MANAGEMENT).toBe('DoNotRequest')
  })
})

describe('Noah reference ids and transmission', () => {
  it('parses Z and offset timestamps and rejects a no-offset string', () => {
    expect(parseNoahTransmission('2026-10-04T12:00:00Z')).toBeInstanceOf(Date)
    expect(parseNoahTransmission('2026-10-04T12:00:00+00:00')).toBeInstanceOf(Date)
    expect(parseNoahTransmission('2026-10-04T12:00:00')).toBeNull()
    expect(parseNoahTransmission('  2026-10-04T12:00:00.5Z  ')).toBeInstanceOf(Date)
    expect(parseNoahTransmission('2026-13-01T12:00:00Z')).toBeNull()
    expect(parseNoahTransmission(12)).toBeNull()
  })

  it('keeps allowlisted rels and drops the rest', () => {
    const refs = parseNoahReferenceIds([
      { Rel: 'self', ResourceId: 'abc' },
      { rel: 'selfLegacyId', resourceId: ' legacy ' },
      { Rel: 'patient', ResourceId: 'nope' },
      { Rel: 'self', ResourceId: 'x'.repeat(37) },
      { Rel: 'self', ResourceId: '   ' },
      { Rel: 1, ResourceId: 'nope' },
      null,
      'row',
    ])
    expect(refs).toEqual([
      { rel: 'self', resourceId: 'abc' },
      { rel: 'selfLegacyId', resourceId: 'legacy' },
    ])
    expect(parseNoahReferenceIds(null)).toEqual([])
    const eight = Array.from({ length: 9 }, (_, index) => ({
      rel: 'self',
      resourceId: `id${index}`,
    }))
    expect(parseNoahReferenceIds(eight)).toHaveLength(8)
  })

  it('parses the QVR-73 PatientMerged fixture into mergeSurvivorGuid and fails closed when DestinationId is missing', () => {
    const [parsed] = normalizeEvent(patientMergedFixture[0])
    expect(parsed).toBeDefined()
    expect(parsed!.eventType).toBe('PatientMerged')
    expect(parsed!.resourceId).toBe('00000000-0000-4000-8000-000000000011')
    expect(parsed!.mergeSurvivorGuid).toBe('00000000-0000-4000-8000-000000000012')
    expect(parsed!.transmissionAt?.toISOString()).toBe('2026-10-16T00:00:00.000Z')
    expect(JSON.parse(parsed!.referenceIdsJson!)).toEqual([
      { rel: 'selfLegacyId', resourceId: '1000' },
      { rel: 'DestinationId', resourceId: '00000000-0000-4000-8000-000000000012' },
      { rel: 'DestinationLegacyId', resourceId: '1002' },
    ])

    // Malformed / missing DestinationId fails closed (null -> merge_parties_missing)
    const [missingDest] = normalizeEvent({
      ...patientMergedFixture[0],
      Event: {
        ResourceId: '00000000-0000-4000-8000-000000000011',
        References: [{ Rel: 'selfLegacyId', ResourceId: '1000' }],
      },
    })
    expect(missingDest!.mergeSurvivorGuid).toBeNull()

    // Non-GUID DestinationId fails closed
    expect(
      parseMergeSurvivorGuid('PatientMerged', [{ rel: 'DestinationId', resourceId: 'not-a-guid' }]),
    ).toBeNull()

    // Non-PatientMerged events never populate mergeSurvivorGuid
    expect(
      parseMergeSurvivorGuid('PatientUpdated', [
        { rel: 'DestinationId', resourceId: '00000000-0000-4000-8000-000000000012' },
      ]),
    ).toBeNull()
  })
})

describe('active patient predicates', () => {
  const live = {
    ehrSystem: NOAH_ES_EHR_CODE,
    deactivatedAt: null,
    noahDeletedAt: null,
    noahMergedIntoPatientId: null,
  }

  it('builds the three SQL helpers with property names', () => {
    expect(noahOnlyPatientSql('patient')).toContain(`ehrSystem = ${NOAH_ES_EHR_CODE}`)
    expect(noahOnlyPatientColumnSql('p')).toBe(`p.ehr_system = ${NOAH_ES_EHR_CODE}`)
    expect(noahRetiredPatientSql('patient')).toContain('noahDeletedAt IS NOT NULL')
    expect(noahRetiredPatientColumnSql('cdr_patient')).toContain('noah_deleted_at IS NOT NULL')
    expect(noahEsEventPatientLookupSql()).toContain(noahRetiredPatientColumnSql('cdr_patient'))
    expect(noahLinkActiveSql('patient')).toContain('noahPatientGuid IS NOT NULL')
    expect(noahLinkActiveSql('patient')).toContain('noah_es_guid_tombstone')
    expect(activePatientSql('patient')).toBe(
      `patient.deactivatedAt IS NULL AND ${noahRetiredPatientSql('patient')}`,
    )
    expect(activeMeasureSql('measure')).toBe('measure.deactivatedAt IS NULL')
  })

  it('hides a Noah-only deleted or merged patient and keeps a Suno-matched one', () => {
    expect(isNoahOnlyPatient(live)).toBe(true)
    expect(isActivePatient(live)).toBe(true)
    expect(isActivePatient({ ...live, noahDeletedAt: new Date() })).toBe(false)
    expect(isActivePatient({ ...live, noahMergedIntoPatientId: 9 })).toBe(false)
    expect(
      isActivePatient({
        ...live,
        ehrSystem: 1,
        noahDeletedAt: new Date(),
        noahMergedIntoPatientId: 9,
      }),
    ).toBe(true)
    expect(isActivePatient({ ...live, deactivatedAt: new Date(), ehrSystem: 1 })).toBe(false)
  })
})

describe('deleted-list query schema', () => {
  it('rejects pageSize 201 and page 0 without coercing them into range', () => {
    expect(noahDeletedListQuerySchema.safeParse({ page: '0', pageSize: '50' }).success).toBe(false)
    expect(noahDeletedListQuerySchema.safeParse({ page: '1', pageSize: '201' }).success).toBe(false)
    expect(noahDeletedListQuerySchema.safeParse({ page: '201', pageSize: '50' }).success).toBe(
      false,
    )
    expect(noahDeletedListQuerySchema.safeParse({ page: '50', pageSize: '200' }).success).toBe(true)
    expect(noahDeletedListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 50 })
  })

  it('treats an old patient body with no kind as a live chart', () => {
    const parsed = cdrPatientDetailResponseSchema.parse({
      patient: { slug: 'pat' },
      policies: [],
      measures: [],
      rawPayloadAccess: 'granted',
    })
    expect(parsed).toMatchObject({ kind: 'patient', noahPatientNotice: null })
  })
})

describe('lifecycle handlers that do not guess', () => {
  it('returns merge_parties_missing and does not call the writer when the survivor guid is null', async () => {
    const query = vi.fn()
    const outcome = await handleNoahEsPatientMerged({ query } as never, {
      orgId: 1,
      connectionId: 2,
      event: { id: 'e1', resourceId: 'guid-a', mergeSurvivorGuid: null } as NoahEsEvent,
    })
    expect(outcome).toBe('merge_parties_missing')
    expect(query).not.toHaveBeenCalled()

    const missingSource = await handleNoahEsPatientMerged({ query } as never, {
      orgId: 1,
      connectionId: 2,
      event: {
        id: 'e2',
        resourceId: '   ',
        mergeSurvivorGuid: '00000000-0000-4000-8000-000000000012',
      } as NoahEsEvent,
    })
    expect(missingSource).toBe('merge_parties_missing')
    expect(query).not.toHaveBeenCalled()

    const selfCycle = await handleNoahEsPatientMerged({ query } as never, {
      orgId: 1,
      connectionId: 2,
      event: {
        id: 'e3',
        resourceId: '00000000-0000-4000-8000-000000000011',
        mergeSurvivorGuid: '00000000-0000-4000-8000-000000000011',
        transmissionAt: null,
      } as NoahEsEvent,
    })
    expect(selfCycle).toBe('merge_cycle')
  })

  it('logs field requirements and returns the ignored outcome', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(handleNoahEsFieldRequirements('evt-9')).toBe('field_requirements_logged')
    expect(String(error.mock.calls[0]?.[0])).toContain('eventId=evt-9')
    expect(String(error.mock.calls[0]?.[0])).not.toMatch(/guid/i)
  })

  it('logs guid reuse without a patient name', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    logNoahEsGuidReuse('harvest', 'run-1')
    expect(error.mock.calls[0]?.[0]).toBe('[noah-es] guid reuse target=harvest eventId=run-1')
    error.mockRestore()
  })

  it('logs a second merge without a guid', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    logNoahEsMergeDisagreement('api', 'evt-ac')
    expect(error.mock.calls[0]?.[0]).toBe('[noah-es] merge disagreement target=api eventId=evt-ac')
    expect(String(error.mock.calls[0]?.[0])).not.toMatch(/[0-9a-f]{8}-/)
    error.mockRestore()
  })

  it('treats a null or earlier notice as not newer', () => {
    const stored = new Date('2026-10-01T00:00:00Z')
    expect(noticeIsStrictlyNewer(null, stored)).toBe(false)
    expect(noticeIsStrictlyNewer(null, null)).toBe(false)
    expect(noticeIsStrictlyNewer(stored, null)).toBe(true)
    expect(noticeIsStrictlyNewer(stored, stored)).toBe(false)
    expect(noticeIsStrictlyNewer(new Date('2026-10-02T00:00:00Z'), stored)).toBe(true)
  })
})

function queuedDataSource(results: unknown[], throwOn?: number): DataSource {
  let n = 0
  const query = async () => {
    n += 1
    if (throwOn === n) throw new Error('boom')
    return results[n - 1] ?? []
  }
  return {
    createQueryRunner: () => ({
      connect: async () => undefined,
      startTransaction: async () => undefined,
      commitTransaction: async () => undefined,
      rollbackTransaction: async () => undefined,
      release: async () => undefined,
      query,
    }),
    query,
    getRepository: () => ({
      extend: () => ({ insert: async () => undefined }),
      findOne: async () => null,
    }),
  } as unknown as DataSource
}

describe('lifecycle coercion and deleted-list clocks', () => {
  const base = { orgId: 1, connectionId: 2, eventId: 'evt' }

  it('rolls back when a write throws', async () => {
    await expect(
      applyPatientDeleted(queuedDataSource([], 1), {
        ...base,
        guid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        transmissionAt: null,
      }),
    ).rejects.toThrow('boom')
  })

  it('reads string clocks and a merged tombstone without writing a patient', async () => {
    const merged = await applyPatientDeleted(
      queuedDataSource([
        [],
        [],
        [
          {
            id: '1',
            noahGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
            kind: 'merged',
            mergedIntoGuid: null,
            patientId: null,
            transmissionAt: '2026-10-04 12:00:00',
            createdAt: '',
          },
        ],
      ]),
      { ...base, guid: '  AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA  ', transmissionAt: null },
    )
    expect(merged.outcome).toBe('merged_source_deleted')
    const source = {
      id: 4,
      ehrSystem: 5,
      ehrId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab',
      noahPatientGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab',
      noahDeletedAt: '2026-10-04T12:00:00+00:00',
      noahMergedIntoPatientId: null,
      sourceCaptureId: '9',
    }
    const reuse = await applyPatientMerged(
      queuedDataSource([
        [source],
        [source],
        [
          {
            kind: 'deleted',
            noahGuid: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
            transmissionAt: 5,
            createdAt: '   ',
            patientId: null,
            mergedIntoGuid: null,
            id: '2',
          },
        ],
      ]),
      {
        ...base,
        sourceGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab',
        survivorGuid: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        transmissionAt: new Date('2026-10-05T00:00:00Z'),
      },
    )
    expect(reuse.outcome).toBe('guid_reuse')
  })

  it('logs a newer merge for an already-merged patient and writes nothing', async () => {
    const source = {
      id: 4,
      ehrSystem: 5,
      ehrId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab',
      noahPatientGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab',
      noahDeletedAt: null,
      noahMergedIntoPatientId: null,
      sourceCaptureId: '9',
    }
    const tomb = {
      kind: 'merged',
      noahGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab',
      transmissionAt: '2026-10-04 12:00:00',
      createdAt: '2026-10-04 12:00:00',
      patientId: 4,
      mergedIntoGuid: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      id: '2',
    }
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const later = await applyPatientMerged(queuedDataSource([[source], [source], [tomb]]), {
      ...base,
      sourceGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab',
      survivorGuid: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
      transmissionAt: new Date('2026-10-05T00:00:00Z'),
      target: 'api',
    })
    expect(later.outcome).toBe('already_merged')
    expect(later.changed).toBe(false)
    expect(error.mock.calls[0]?.[0]).toBe('[noah-es] merge disagreement target=api eventId=evt')
    expect(String(error.mock.calls[0]?.[0])).not.toContain('aaaaaaaa-aaaa')
    error.mockClear()
    const equal = await applyPatientMerged(queuedDataSource([[source], [source], [tomb]]), {
      ...base,
      sourceGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab',
      survivorGuid: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
      transmissionAt: new Date('2026-10-04T12:00:00Z'),
    })
    expect(equal.outcome).toBe('stale_merge')
    expect(error.mock.calls).toHaveLength(0)

    // N34: strictly newer resend naming the SAME survivor does not log disagreement
    const sameSurvivor = await applyPatientMerged(queuedDataSource([[source], [source], [tomb]]), {
      ...base,
      sourceGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab',
      survivorGuid: 'BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB',
      transmissionAt: new Date('2026-10-06T00:00:00Z'),
      target: 'api',
    })
    expect(sameSurvivor.outcome).toBe('already_merged')
    expect(sameSurvivor.changed).toBe(false)
    expect(error.mock.calls).toHaveLength(0)

    // N34 + BH73B-3: chained-hop survivor resend does not raise a false disagreement
    const hopIntermediate = {
      id: 5,
      ehrSystem: 5,
      ehrId: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
      noahPatientGuid: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
      noahDeletedAt: null,
      noahMergedIntoPatientId: 6,
      sourceCaptureId: '9',
    }
    const hopFinal = {
      id: 6,
      ehrSystem: 5,
      ehrId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      noahPatientGuid: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      noahDeletedAt: null,
      noahMergedIntoPatientId: null,
      sourceCaptureId: '9',
    }
    const chainedSameSurvivor = await applyPatientMerged(
      queuedDataSource([
        [source, hopIntermediate, hopFinal],
        [source, hopIntermediate, hopFinal],
        [tomb],
      ]),
      {
        ...base,
        sourceGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab',
        survivorGuid: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
        transmissionAt: new Date('2026-10-07T00:00:00Z'),
        target: 'api',
      },
    )
    expect(chainedSameSurvivor.outcome).toBe('already_merged')
    expect(chainedSameSurvivor.changed).toBe(false)
    expect(error.mock.calls).toHaveLength(0)
    error.mockRestore()
  })

  it('throws when a hop appears between the read and the lock', async () => {
    const source = {
      id: 4,
      ehrSystem: 5,
      ehrId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab',
      noahPatientGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab',
      noahDeletedAt: null,
      noahMergedIntoPatientId: 99,
      sourceCaptureId: '9',
    }
    await expect(
      applyPatientMerged(queuedDataSource([[source], [source]]), {
        ...base,
        sourceGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab',
        survivorGuid: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        transmissionAt: new Date('2026-10-05T00:00:00Z'),
      }),
    ).rejects.toThrow('noah patient lock did not converge')
  })

  it('deletes an action from string clocks when the locator update reports no row count', async () => {
    const created = await applyActionDeleted(
      queuedDataSource([
        [],
        [],
        [{ transmissionAt: '2026-10-04 12:00:00', createdAt: 'not-a-date' }],
        {},
        [{ patientId: 1 }, { patientId: 2 }],
        {},
        { affectedRows: 1 },
      ]),
      { ...base, actionId: 'CCCCCCCC-CCCC-CCCC-CCCC-CCCCCCCCCCCC', transmissionAt: null },
    )
    expect(created.outcome).toBe('action_deleted')
    expect(created.changed).toBe(true)
    const again = await applyActionDeleted(
      queuedDataSource([
        [{ id: '1', transmissionAt: null, createdAt: new Date() }],
        [{ transmissionAt: null, createdAt: new Date(Number.NaN) }],
        { affectedRows: 0 },
        [{ patientId: 9 }],
        { affectedRows: 0 },
      ]),
      {
        ...base,
        actionId: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
        transmissionAt: new Date('2026-10-05T00:00:00Z'),
      },
    )
    expect(again.outcome).toBe('action_deleted')
    expect(again.changed).toBe(false)
  })

  it('treats a missing row count as zero on stamp', async () => {
    expect(
      await readDeletedGuidTombstone(
        queuedDataSource([[]]),
        1,
        'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      ),
    ).toBeNull()
    expect(
      await readDeletedGuidTombstone(
        queuedDataSource([[{ kind: 'merged' }]]),
        1,
        'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      ),
    ).toEqual({ kind: 'merged' })
    expect(
      await stampNoahPatientGuid(queuedDataSource([[], {}]), {
        orgId: 1,
        patientId: 4,
        guid: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      }),
    ).toBe(false)
  })

  it('sorts mixed clocks and drops a row with no patient', async () => {
    const dataSource = {
      async query(sql: string) {
        if (sql.includes('locatorId')) return [{ locatorId: '9' }]
        if (sql.includes('COUNT(*)')) {
          if (sql.includes('noah_es_action_locator')) return []
          if (sql.includes("kind = 'merged'")) return [{ n: null }]
          return [{ n: '3' }]
        }
        if (sql.includes('noah_deleted_at')) {
          return [
            {
              patientSlug: 'b',
              sourceId: 2,
              measureSlug: '',
              noahOnly: 1,
              occurredAt: '2026-10-05 12:00:00',
              transmissionAt: null,
            },
            {
              patientSlug: 'a',
              sourceId: 1,
              measureSlug: null,
              noahOnly: true,
              occurredAt: '2026-10-04T12:00:00.000Z',
              transmissionAt: '2026-10-04T12:00:00.000Z',
            },
            { patientSlug: null, sourceId: null, occurredAt: 'nope', transmissionAt: 4 },
            {
              patientSlug: 'a',
              sourceId: '',
              measureSlug: '',
              noahOnly: 0,
              occurredAt: '',
              transmissionAt: '   ',
            },
          ]
        }
        if (sql.includes('noah_es_action_locator')) {
          return [
            {
              sourceId: '10',
              patientSlug: 'a',
              measureSlug: 'm',
              occurredAt: new Date('2026-10-04T12:00:00.000Z'),
              transmissionAt: new Date(Number.NaN),
            },
            {
              sourceId: 'x',
              patientSlug: 'z',
              measureSlug: 'a',
              occurredAt: '2026-10-04T12:00:00+00:00',
              transmissionAt: '2026-10-04T12:00:00+00:00',
            },
            {
              sourceId: 'y',
              patientSlug: 'z',
              measureSlug: 'b',
              occurredAt: '2026-10-04T12:00:00+00:00',
              transmissionAt: null,
            },
          ]
        }
        return [
          {
            sourceId: 'q',
            patientSlug: 'c',
            survivorPatientSlug: null,
            measureSlug: '',
            occurredAt: '2026-10-06T12:00:00Z',
            transmissionAt: null,
          },
          {
            sourceId: 'p',
            patientSlug: 'd',
            survivorPatientSlug: 'surv',
            measureSlug: '',
            occurredAt: '2026-10-01T12:00:00Z',
            transmissionAt: '2026-10-01T12:00:00Z',
          },
        ]
      },
    } as unknown as DataSource
    resetUnclockedActionLog()
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const listed = await listNoahDeletedRows(dataSource, { orgId: 1, offset: 0, limit: 2 })
    expect(listed.rows.length).toBeGreaterThan(0)
    expect(
      listed.rows.every(
        (row) => row.occurredAtSource === 'noah' || row.occurredAtSource === 'received',
      ),
    ).toBe(true)
    const chart = await listNoahDeletedRows(dataSource, {
      orgId: 1,
      offset: 0,
      limit: 2,
      patientSlug: 'a',
    })
    expect(chart.total).toBeGreaterThanOrEqual(0)
    expect(error.mock.calls.some((call) => String(call[0]).includes('locatorId=9'))).toBe(true)
    error.mockRestore()
  })

  it('lets a chart call log without suppressing the later practice list, and evicts the oldest org', async () => {
    resetUnclockedActionLog()
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const dataSource = {
      async query(sql: string) {
        if (sql.includes('locatorId')) return [{ locatorId: '9' }]
        if (sql.includes('COUNT(*)')) return [{ n: 0 }]
        return []
      },
    } as unknown as DataSource
    await listNoahDeletedRows(dataSource, {
      orgId: 1,
      offset: 0,
      limit: 1,
      patientSlug: 'chart',
    })
    expect(error.mock.calls.some((call) => String(call[0]).includes('locatorId=9'))).toBe(true)
    error.mockClear()
    await listNoahDeletedRows(dataSource, { orgId: 1, offset: 0, limit: 1 })
    expect(error.mock.calls.some((call) => String(call[0]).includes('locatorId=9'))).toBe(true)
    error.mockClear()
    await listNoahDeletedRows(dataSource, { orgId: 1, offset: 0, limit: 1 })
    expect(error.mock.calls).toHaveLength(0)
    for (let orgId = 2; orgId <= 257; orgId += 1) {
      await listNoahDeletedRows(dataSource, { orgId, offset: 0, limit: 1 })
    }
    error.mockClear()
    await listNoahDeletedRows(dataSource, { orgId: 1, offset: 0, limit: 1 })
    expect(error.mock.calls.some((call) => String(call[0]).includes('locatorId=9'))).toBe(true)
    error.mockRestore()
  })

  it('loads a missing chart, a Suno chart, and a Noah chart that was not merged', async () => {
    const missing = {
      getRepository: () => ({ findOne: async () => null }),
    } as unknown as DataSource
    expect(await resolveChartPatient(missing, 1, 'nope')).toBeNull()
    const suno = {
      getRepository: () => ({
        findOne: async () => ({ ehrSystem: 1, noahMergedIntoPatientId: 9 }),
      }),
    } as unknown as DataSource
    expect((await resolveChartPatient(suno, 1, 'suno'))?.ehrSystem).toBe(1)
    const live = {
      getRepository: () => ({
        findOne: async () => ({ ehrSystem: NOAH_ES_EHR_CODE, noahMergedIntoPatientId: null }),
      }),
    } as unknown as DataSource
    expect(await resolveChartPatient(live, 1, 'live')).not.toBeNull()
  })
})

describe('audit redaction for Noah identifiers', () => {
  it('redacts guid, action, and reference keys', () => {
    const redacted = redactDetails({
      outcome: 'patient_deleted',
      noah_guid: 'secret-guid',
      noahGuid: 'secret-guid',
      merged_into_guid: 'other',
      action_id: 'act',
      merge_survivor_guid: 'surv',
      reference_ids_json: '[]',
      page: 1,
    })
    expect(redacted.outcome).toBe('patient_deleted')
    expect(redacted.page).toBe(1)
    expect(redacted.noah_guid).toBe('[REDACTED]')
    expect(redacted.noahGuid).toBe('[REDACTED]')
    expect(redacted.merged_into_guid).toBe('[REDACTED]')
    expect(redacted.action_id).toBe('[REDACTED]')
    expect(redacted.merge_survivor_guid).toBe('[REDACTED]')
    expect(redacted.reference_ids_json).toBe('[REDACTED]')
  })
})
