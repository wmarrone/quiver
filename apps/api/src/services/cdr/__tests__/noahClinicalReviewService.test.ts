import { requireNoahEsEhrSystem } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import type { DataSource } from 'typeorm'
import { CdrPatient } from '../../../entities/CdrPatient'
import { CdrSourceCapture } from '../../../entities/CdrSourceCapture'
import { NoahEsActionLocator } from '../../../entities/NoahEsActionLocator'
import {
  NOAH_ES_CHART_PATIENT_EXISTS_SQL,
  NoahClinicalReviewService,
} from '../noahClinicalReviewService'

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
    expect(JSON.stringify(linked.body)).toContain('note')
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
})
