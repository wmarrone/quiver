import { requireNoahEsEhrSystem } from '@quiver/types'
import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { NOAH_PATIENT_CHART_SELECT_SQL } from '../../../cdr/adapters/noahEs/noahPatientRecordView'
import type * as XmlDecode from '../../../cdr/adapters/suno/sunoNoahXmlDecode'
import { CdrPatient } from '../../../entities/CdrPatient'
import { CdrSourceCapture } from '../../../entities/CdrSourceCapture'
import { NoahEsActionLocator } from '../../../entities/NoahEsActionLocator'
import {
  NOAH_ES_CHART_PATIENT_EXISTS_SQL,
  NoahClinicalReviewService,
} from '../noahClinicalReviewService'

const { decodeBase64Utf8 } = vi.hoisted(() => ({ decodeBase64Utf8: vi.fn() }))

vi.mock('../../../cdr/adapters/suno/sunoNoahXmlDecode', async (importOriginal) => {
  const actual = await importOriginal<typeof XmlDecode>()
  decodeBase64Utf8.mockImplementation(actual.decodeBase64Utf8)
  return { ...actual, decodeBase64Utf8 }
})

const PATIENT = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const ACTION = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'

function patient(overrides: Partial<CdrPatient> = {}): CdrPatient {
  return {
    id: 7,
    orgId: 3,
    slug: 'patslug',
    noahPatientGuid: PATIENT,
    givenName: 'Ada',
    familyName: 'Lovelace',
    middleName: null,
    displayFullName: null,
    dateOfBirth: '1973-10-04',
    email: 'ada@example.test',
    phone: null,
    addressLine1: null,
    addressLine2: null,
    city: null,
    state: null,
    country: null,
    postalCode: null,
    ehrId: 'suno-1',
    ehrUpdatedAt: null,
    deactivatedAt: null,
    ...overrides,
  } as CdrPatient
}

function patientDetailQuery(row: CdrPatient) {
  const qb = {
    where() {
      return qb
    },
    andWhere() {
      return qb
    },
    getOne: async () => row,
  }
  return qb
}

function journalCapture(): CdrSourceCapture {
  return {
    id: '1',
    slug: 'capslug',
    ehrRecordId: ACTION,
    lastSeenAt: new Date('2024-01-02T00:00:00.000Z'),
    omittedPathsJson: null,
    rawPayload: {
      actionId: ACTION,
      dataTypeCode: 256,
      description: 'Journal',
      data: {
        legacyData: {
          base64EncodedData: Buffer.from('<Journal>note</Journal>', 'utf8').toString('base64'),
        },
      },
    },
  } as unknown as CdrSourceCapture
}

/** The summary query. The size the database would measure is computed from the payload here. */
function summaryQuery(captures: CdrSourceCapture[], chartRow?: Record<string, unknown>) {
  const qb = {
    select: () => qb,
    addSelect: () => qb,
    where: () => qb,
    andWhere: () => qb,
    orderBy: () => qb,
    addOrderBy: () => qb,
    limit: () => qb,
    getRawOne: async () => chartRow,
    getRawAndEntities: async () => ({
      entities: captures.map((row) => ({ ...row, rawPayload: null }) as CdrSourceCapture),
      raw: captures.map((row) => {
        const encoded = (
          row.rawPayload as { data?: { legacyData?: { base64EncodedData?: string } } } | null
        )?.data?.legacyData?.base64EncodedData
        return {
          encodedChars: encoded == null ? null : String(encoded.length),
          actionDescription: null,
          actionDate: null,
        }
      }),
    }),
  }
  return qb
}

describe('NoahClinicalReviewService', () => {
  it('lists only patients with a current NOAH ES chart and hides deactivated rows by default', async () => {
    const wheres: string[] = []
    const qb = {
      where(sql: string) {
        wheres.push(sql)
        return this
      },
      andWhere(sql: string) {
        wheres.push(sql)
        return this
      },
      clone() {
        return this
      },
      getCount: async () => 1,
      orderBy() {
        return this
      },
      addOrderBy() {
        return this
      },
      skip() {
        return this
      },
      take() {
        return this
      },
      getMany: async () => [patient()],
    }
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => qb }),
    } as unknown as DataSource
    const active = await new NoahClinicalReviewService(dataSource).list({ orgId: 3, query: {} })
    expect(active.ok).toBe(true)
    expect(wheres).toContain(NOAH_ES_CHART_PATIENT_EXISTS_SQL)
    expect(NOAH_ES_CHART_PATIENT_EXISTS_SQL).toContain("ehr_record_kind = 'patient'")
    expect(NOAH_ES_CHART_PATIENT_EXISTS_SQL).toContain('noah_patient_guid IS NOT NULL')
    expect(NOAH_ES_CHART_PATIENT_EXISTS_SQL).toContain('superseded_at IS NULL')
    expect(wheres).toContain('patient.deactivatedAt IS NULL')
    wheres.length = 0
    await new NoahClinicalReviewService(dataSource).list({
      orgId: 3,
      query: { includeDeactivated: 'true' },
    })
    expect(wheres).not.toContain('patient.deactivatedAt IS NULL')
    expect(requireNoahEsEhrSystem().code).toBeGreaterThan(0)
  })

  it('returns a journal with no patient id when the locator exists, and nothing when it does not', async () => {
    const row = patient()
    const locator = {
      actionId: ACTION,
      sessionId: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
      dataType: 256,
    } as NoahEsActionLocator
    const capture = journalCapture()
    const chartLookups: Array<{
      where?: { orgId?: number; ehrRecordKind?: string; ehrRecordId?: string }
    }> = []
    function source(locators: NoahEsActionLocator[]): DataSource {
      return {
        getRepository(entity: unknown) {
          if (entity === CdrPatient) {
            return {
              findOne: async () => row,
              createQueryBuilder: () => patientDetailQuery(row),
            }
          }
          if (entity === CdrSourceCapture) {
            return {
              exist: async (options: {
                where?: { orgId?: number; ehrRecordKind?: string; ehrRecordId?: string }
              }) => {
                chartLookups.push(options)
                return true
              },
              createQueryBuilder: () => summaryQuery(locators.length > 0 ? [capture] : []),
              find: async () => (locators.length > 0 ? [capture] : []),
            }
          }
          if (entity === NoahEsActionLocator) return { find: async () => locators }
          throw new Error('unexpected repository')
        },
      } as unknown as DataSource
    }
    const linked = await new NoahClinicalReviewService(source([locator])).detail({
      orgId: 3,
      slug: 'patslug',
    })
    expect(linked.ok).toBe(true)
    if (!linked.ok) return
    expect(linked.body.sessions[0]?.actions[0]).toMatchObject({
      captureSlug: 'capslug',
      label: 'Journal',
      presentation: 'public',
    })
    expect(JSON.stringify(linked.body)).not.toContain('note')
    expect(linked.body.sessions[0]?.actions[0]?.outline?.[0]?.label).toBe('Journal Entry')
    expect(JSON.stringify(linked.body)).not.toContain(PATIENT)
    expect(chartLookups[0]?.where).toMatchObject({
      orgId: 3,
      ehrRecordKind: 'patient',
      ehrRecordId: PATIENT,
    })
    expect(chartLookups[0]).not.toHaveProperty('select')
    const unlinked = await new NoahClinicalReviewService(source([])).detail({
      orgId: 3,
      slug: 'patslug',
    })
    expect(unlinked.ok).toBe(true)
    if (!unlinked.ok) return
    expect(unlinked.body.sessions).toEqual([])
    capture.parseRejectionsJson = [
      { status: 'parse_rejected', reason: 'base64_over_cap', byteSize: 12 },
    ]
    capture.omittedPathsJson = ['data.legacyData.base64EncodedData']
    const rejected = await new NoahClinicalReviewService(source([locator])).detail({
      orgId: 3,
      slug: 'patslug',
    })
    expect(rejected.ok).toBe(true)
    if (!rejected.ok) return
    expect(rejected.body.sessions[0]?.actions[0]).toMatchObject({
      omittedField: true,
      presentation: 'stub',
      parseRejections: [{ reason: 'base64_over_cap', byteSize: 12 }],
    })
    expect(JSON.stringify(rejected.body)).not.toContain('base64EncodedData')
  })

  it('returns 404 when the patient has a GUID but no current NOAH ES chart', async () => {
    const dataSource = {
      getRepository(entity: unknown) {
        if (entity === CdrPatient) {
          return {
            findOne: async () => patient(),
            createQueryBuilder: () => patientDetailQuery(patient()),
          }
        }
        if (entity === CdrSourceCapture) return { exist: async () => false }
        throw new Error('unexpected repository')
      },
    } as unknown as DataSource
    const result = await new NoahClinicalReviewService(dataSource).detail({
      orgId: 3,
      slug: 'patslug',
    })
    expect(result).toEqual({ ok: false, status: 404, message: 'Patient not found' })
  })

  it('stubs over-budget and over-cap actions from their stored size without loading or decoding them', async () => {
    const row = patient()
    const publicXml = (bytes: number) =>
      `<Note>${'a '.repeat((bytes - '<Note></Note>'.length) / 2)}</Note>`
    const capture = (id: string, action: string, bytes: number): CdrSourceCapture =>
      ({
        id,
        slug: `slug${id}`,
        ehrRecordId: action,
        lastSeenAt: new Date('2024-01-02T00:00:00.000Z'),
        omittedPathsJson: null,
        parseRejectionsJson: null,
        rawPayload: {
          actionId: action,
          dataTypeCode: 256,
          description: 'Journal',
          data: {
            legacyData: {
              base64EncodedData: Buffer.from(publicXml(bytes), 'utf8').toString('base64'),
            },
          },
        },
      }) as unknown as CdrSourceCapture
    // One action over the 1 MiB display cap, then five of 900 KB against a 4 MiB request budget.
    const sizes = [2 * 1024 * 1024, ...Array.from({ length: 5 }, () => 900_000)]
    const captures = sizes.map((bytes, index) =>
      capture(String(index + 1), `action-${index + 1}`, bytes),
    )
    const locators = captures.map(
      (item) =>
        ({ actionId: item.ehrRecordId, sessionId: null, dataType: 256 }) as NoahEsActionLocator,
    )
    const loadedIds: string[][] = []
    const source = {
      getRepository(entity: unknown) {
        if (entity === CdrPatient) {
          return { createQueryBuilder: () => patientDetailQuery(row) }
        }
        if (entity === CdrSourceCapture) {
          return {
            exist: async () => true,
            createQueryBuilder: () => summaryQuery(captures),
            find: async (options: { where: { id: { _value: string[] } } }) => {
              const ids = options.where.id._value
              loadedIds.push(ids)
              return captures.filter((item) => ids.includes(item.id))
            },
          }
        }
        if (entity === NoahEsActionLocator) return { find: async () => locators }
        throw new Error('unexpected repository')
      },
    } as unknown as DataSource
    decodeBase64Utf8.mockClear()

    const result = await new NoahClinicalReviewService(source).detail({ orgId: 3, slug: 'patslug' })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(loadedIds).toEqual([['2', '3', '4', '5']])
    expect(decodeBase64Utf8).toHaveBeenCalledTimes(4)
    const actions = result.body.sessions.flatMap((session) => session.actions)
    const bySlug = new Map(actions.map((action) => [action.captureSlug, action]))
    expect(bySlug.get('slug1')).toMatchObject({
      presentation: 'stub',
      parseRejections: [{ reason: 'over_display_cap' }],
    })
    expect(bySlug.get('slug6')).toMatchObject({
      presentation: 'stub',
      parseRejections: [{ reason: 'over_review_budget' }],
    })
    for (const slug of ['slug2', 'slug3', 'slug4', 'slug5']) {
      expect(bySlug.get(slug)?.presentation).toBe('public')
    }
  })

  it('reads the patient record from the current chart capture with the key-restricted select only', async () => {
    const row = patient({ middleName: 'Testmiddle' })
    const selects: string[] = []
    const wheres: Array<{ sql: string; params?: Record<string, unknown> }> = []
    const chartQuery = {
      select(sql: string) {
        selects.push(sql)
        return chartQuery
      },
      addSelect(sql: string) {
        selects.push(sql)
        return chartQuery
      },
      where(sql: string, params?: Record<string, unknown>) {
        wheres.push({ sql, params })
        return chartQuery
      },
      andWhere(sql: string, params?: Record<string, unknown>) {
        wheres.push({ sql, params })
        return chartQuery
      },
      orderBy: () => chartQuery,
      addOrderBy: () => chartQuery,
      limit: () => chartQuery,
      getRawOne: async () => ({
        refused: 0,
        omittedPaths: null,
        chart: { patientNo: 'TEST-PN-7', active: 'false' },
      }),
    }
    const source = {
      getRepository(entity: unknown) {
        if (entity === CdrPatient) return { createQueryBuilder: () => patientDetailQuery(row) }
        if (entity === CdrSourceCapture) {
          return { exist: async () => true, createQueryBuilder: () => chartQuery }
        }
        if (entity === NoahEsActionLocator) return { find: async () => [] }
        throw new Error('unexpected repository')
      },
    } as unknown as DataSource

    const result = await new NoahClinicalReviewService(source).detail({ orgId: 3, slug: 'patslug' })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(selects).toEqual([
      'cap.raw_payload IS NULL',
      'cap.omitted_paths_json',
      NOAH_PATIENT_CHART_SELECT_SQL,
    ])
    expect(wheres).toEqual(
      expect.arrayContaining([
        { sql: 'cap.orgId = :orgId', params: { orgId: 3 } },
        { sql: "cap.ehrRecordKind = 'patient'", params: undefined },
        { sql: 'cap.ehrRecordId = :noahPatientGuid', params: { noahPatientGuid: PATIENT } },
        { sql: 'cap.supersededAt IS NULL', params: undefined },
      ]),
    )
    const byField = new Map(result.body.record.map((entry) => [entry.field, entry.value]))
    expect(byField.get('MiddleName')).toEqual({ kind: 'text', text: 'Testmiddle' })
    expect(byField.get('PatientNo')).toEqual({ kind: 'text', text: 'TEST-PN-7' })
    expect(byField.get('Active')).toEqual({ kind: 'boolean', value: false })
    expect(byField.get('Comment')).toEqual({ kind: 'not_recorded' })
  })

  it('expands an over_review_budget action with a private slot and returns the Encrypted marker with no body', async () => {
    const slot = 'SLOT-MARKER-SERVICE-TEST'
    const row = patient()
    const publicXml = (bytes: number) =>
      `<Note>${'a '.repeat((bytes - '<Note></Note>'.length) / 2)}</Note>`
    const capture = (
      id: string,
      actionId: string,
      xml: string,
      extra: Record<string, unknown> = {},
    ): CdrSourceCapture =>
      ({
        id,
        slug: `slug${id}`,
        ehrRecordId: actionId,
        lastSeenAt: new Date('2024-01-02T00:00:00.000Z'),
        omittedPathsJson: null,
        parseRejectionsJson: null,
        rawPayload: {
          actionId,
          dataTypeCode: 256,
          description: 'Journal',
          ...extra,
          data: {
            legacyData: {
              base64EncodedData: Buffer.from(xml, 'utf8').toString('base64'),
            },
          },
        },
      }) as unknown as CdrSourceCapture
    const fillers = Array.from({ length: 4 }, (_, index) =>
      capture(String(index + 1), `action-${index + 1}`, publicXml(1_000_000)),
    )
    const targetXml = `<Journal><Keep>${'k '.repeat(100_000)}</Keep></Journal>`
    const target = capture('9', 'action-target', targetXml, { privateBlob: slot })
    const captures = [...fillers, target]
    const locators = captures.map(
      (item) =>
        ({ actionId: item.ehrRecordId, sessionId: null, dataType: 256 }) as NoahEsActionLocator,
    )
    const source = {
      getRepository(entity: unknown) {
        if (entity === CdrPatient) {
          return { createQueryBuilder: () => patientDetailQuery(row) }
        }
        if (entity === CdrSourceCapture) {
          return {
            exist: async () => true,
            createQueryBuilder: () => summaryQuery(captures),
            find: async (options: { where: { id: { _value: string[] } } }) => {
              const ids = options.where.id._value
              return captures.filter((item) => ids.includes(item.id))
            },
          }
        }
        if (entity === NoahEsActionLocator) return { find: async () => locators }
        throw new Error('unexpected repository')
      },
    } as unknown as DataSource
    const service = new NoahClinicalReviewService(source)
    const detail = await service.detail({ orgId: 3, slug: 'patslug' })
    expect(detail.ok).toBe(true)
    if (!detail.ok) return
    const targetAction = detail.body.sessions
      .flatMap((session) => session.actions)
      .find((item) => item.captureSlug === 'slug9')
    expect(targetAction).toMatchObject({
      presentation: 'stub',
      expandable: true,
      parseRejections: [{ reason: 'over_review_budget' }],
    })
    expect(JSON.stringify(detail.body)).not.toContain(slot)
    const expanded = await service.expand({
      orgId: 3,
      slug: 'patslug',
      captureSlug: 'slug9',
      cursor: null,
    })
    expect(expanded.ok).toBe(true)
    if (!expanded.ok) return
    expect(expanded.body.nodes[0]).toEqual({
      label: 'Encrypted',
      encrypted: true,
      expandable: false,
    })
    expect(expanded.body.nodes[0]).not.toHaveProperty('value')
    expect(JSON.stringify(expanded.body)).toContain('Encrypted')
    expect(JSON.stringify(expanded.body)).not.toContain(slot)
    expect(JSON.stringify(expanded.body)).not.toContain('privateBlob')
  })
})
