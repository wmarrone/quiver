import { CDR_LIST_DEFAULT_PAGE_SIZE, noahActionReadableResponseSchema } from '@quiver/types'
import express from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { CDR_AUDIT_ACTIONS } from '../../audit/cdrAuditActions'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrSourceCapture } from '../../entities/CdrSourceCapture'
import { NoahEsActionLocator } from '../../entities/NoahEsActionLocator'
import { createCdrRouter } from '../../routes/cdr'
import { testPrincipal } from '../testPrincipal'

const mockResolve = vi.fn()
const CALLER_ORG_ID = 3
const NATIONAL_ID_MARKER = 'NATIONAL-ID-MARKER-TEST'
const PHOTO_MARKER = 'PHOTO-IDENTITY-MARKER-TEST'

vi.mock('../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: (...args: unknown[]) => mockResolve(...args),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

function appFor(principal: ReturnType<typeof testPrincipal> | undefined, dataSource: DataSource) {
  const auditLog = vi.fn().mockResolvedValue(undefined)
  const app = express()
  app.use(express.json())
  if (principal != null) {
    app.use((req, _res, next) => {
      req.principal = principal
      req.audit = { log: auditLog } as never
      next()
    })
  }
  app.use(
    '/api/cdr',
    createCdrRouter({
      dataSource,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    }),
  )
  return { app, auditLog }
}

function granted() {
  mockResolve.mockResolvedValue({
    features: ['cdr.clinical-review.read'],
    decisions: { 'cdr.clinical-review.read': { granted: true, visible: true } },
  })
}

function caller() {
  return testPrincipal({
    userId: 2,
    orgId: CALLER_ORG_ID,
    effectiveOrgId: CALLER_ORG_ID,
    canAccessPhi: true,
  })
}

function listDataSource(): DataSource {
  const qb = {
    where() {
      return this
    },
    andWhere() {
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
    getMany: async () => [
      {
        slug: 'patslug',
        givenName: 'Ada',
        familyName: 'Lovelace',
        displayFullName: null,
        dateOfBirth: '1973-10-04',
        ehrId: null,
        ehrUpdatedAt: null,
        deactivatedAt: null,
      },
    ],
  }
  return { getRepository: () => ({ createQueryBuilder: () => qb }) } as unknown as DataSource
}

function patientDetailQuery(match: (params: Record<string, unknown>) => unknown) {
  return () => {
    const params: Record<string, unknown> = {}
    const qb = {
      where(_clause: string, next?: Record<string, unknown>) {
        Object.assign(params, next)
        return qb
      },
      andWhere(_clause: string, next?: Record<string, unknown>) {
        Object.assign(params, next)
        return qb
      },
      getOne: async () => match(params),
    }
    return qb
  }
}

function detailDataSource(
  dataType = 256,
  loadPayload: () => void = () => undefined,
  xml = `<Root><Journal>note</Journal><Ssnumber>${NATIONAL_ID_MARKER}</Ssnumber><Photo>${PHOTO_MARKER}</Photo></Root>`,
): DataSource {
  const patient = {
    id: 7,
    orgId: CALLER_ORG_ID,
    slug: 'patslug',
    noahPatientGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    givenName: 'Ada',
    familyName: 'Lovelace',
    middleName: null,
    displayFullName: null,
    dateOfBirth: '1973-10-04',
    email: null,
    phone: null,
    addressLine1: null,
    addressLine2: null,
    city: null,
    state: null,
    country: null,
    postalCode: null,
    deactivatedAt: null,
  }
  const capture = {
    id: '1',
    slug: 'capslug',
    ehrRecordId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    lastSeenAt: new Date('2024-01-02T00:00:00.000Z'),
    omittedPathsJson: null,
    rawPayload: {
      description: 'Journal',
      dataTypeCode: 256,
      data: {
        legacyData: {
          base64EncodedData: Buffer.from(xml, 'utf8').toString('base64'),
        },
      },
    },
  }
  return {
    getRepository(entity: unknown) {
      if (entity === CdrPatient) {
        return {
          findOne: async (options: { where?: { orgId?: number } }) =>
            options.where?.orgId === CALLER_ORG_ID ? patient : null,
          createQueryBuilder: patientDetailQuery((params) =>
            params.orgId === CALLER_ORG_ID && params.slug === patient.slug ? patient : null,
          ),
        }
      }
      if (entity === CdrSourceCapture) {
        const encoded = capture.rawPayload.data.legacyData.base64EncodedData
        const summary = {
          select: () => summary,
          addSelect: () => summary,
          where: () => summary,
          andWhere: () => summary,
          orderBy: () => summary,
          addOrderBy: () => summary,
          limit: () => summary,
          getRawOne: async () => ({
            refused: 0,
            omittedPaths: null,
            chart: JSON.stringify({ comment: 'chart comment text', gender: 1 }),
          }),
          getRawAndEntities: async () => ({
            entities: [{ ...capture, rawPayload: null }],
            raw: [
              { encodedChars: String(encoded.length), actionDescription: null, actionDate: null },
            ],
          }),
        }
        return {
          exist: async () => true,
          createQueryBuilder: () => summary,
          find: async () => {
            loadPayload()
            return [capture]
          },
        }
      }
      if (entity === NoahEsActionLocator) {
        return {
          find: async () => [{ actionId: capture.ehrRecordId, sessionId: null, dataType }],
        }
      }
      return { find: async () => [], findOne: async () => null, exist: async () => false }
    },
  } as unknown as DataSource
}

describe('CDR Noah review routes', () => {
  beforeEach(() => {
    mockResolve.mockReset()
  })

  it('returns 403 without the clinical review feature', async () => {
    mockResolve.mockResolvedValue({
      features: ['bullseye.viewer'],
      decisions: {
        'cdr.clinical-review.read': { granted: false, visible: false, reason: 'not-granted' },
        'bullseye.viewer': { granted: true, visible: true },
      },
    })
    const { app } = appFor(caller(), { getRepository: () => ({}) } as unknown as DataSource)
    const res = await request(app).get('/api/cdr/noah/patients')
    expect(res.status).toBe(403)
    expect(JSON.stringify(res.body)).not.toContain(NATIONAL_ID_MARKER)
    expect(JSON.stringify(res.body)).not.toContain(PHOTO_MARKER)
  })

  it('returns 403 when canAccessPhi is false even if the feature resolver granted access', async () => {
    granted()
    const { app } = appFor(
      testPrincipal({
        userId: 2,
        orgId: CALLER_ORG_ID,
        effectiveOrgId: CALLER_ORG_ID,
        canAccessPhi: false,
      }),
      { getRepository: () => ({}) } as unknown as DataSource,
    )
    const res = await request(app).get('/api/cdr/noah/patients')
    expect(res.status).toBe(403)
    expect(JSON.stringify(res.body)).not.toMatch(/givenName|familyName|dateOfBirth/)
    expect(JSON.stringify(res.body)).not.toContain(NATIONAL_ID_MARKER)
    expect(JSON.stringify(res.body)).not.toContain(PHOTO_MARKER)
  })

  it('returns 404 for a patient slug that is not in the effective org', async () => {
    granted()
    const otherOrgPatient = {
      id: 9,
      orgId: 8,
      slug: 'patslug',
      noahPatientGuid: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
      givenName: 'Other',
      familyName: 'Org',
      middleName: null,
      displayFullName: 'Other Org',
      dateOfBirth: '1990-01-01',
      email: null,
      phone: null,
      addressLine1: null,
      addressLine2: null,
      city: null,
      state: null,
      country: null,
      postalCode: null,
      deactivatedAt: null,
    }
    const dataSource = {
      getRepository: () => ({
        findOne: async (options: { where?: { orgId?: number } }) =>
          options.where?.orgId === CALLER_ORG_ID ? null : otherOrgPatient,
        createQueryBuilder: patientDetailQuery((params) =>
          params.orgId === CALLER_ORG_ID ? null : otherOrgPatient,
        ),
        exist: async () => true,
        find: async () => [],
      }),
    } as unknown as DataSource
    const { app } = appFor(caller(), dataSource)
    const res = await request(app).get('/api/cdr/noah/patients/patslug')
    expect(res.status).toBe(404)
    expect(JSON.stringify(res.body)).not.toContain('Other Org')
    expect(JSON.stringify(res.body)).not.toContain(NATIONAL_ID_MARKER)
    expect(JSON.stringify(res.body)).not.toContain(PHOTO_MARKER)
  })

  it('audits the list with a search flag and without the search text or demographics', async () => {
    granted()
    const { app, auditLog } = appFor(caller(), listDataSource())
    const res = await request(app).get('/api/cdr/noah/patients?q=secretname')
    expect(res.status).toBe(200)
    expect(auditLog).toHaveBeenCalledWith(
      {
        action: CDR_AUDIT_ACTIONS.noahPatient.list,
        resourceType: 'cdr_patient',
        resourceId: 0,
        details: {
          count: 1,
          page: 1,
          pageSize: CDR_LIST_DEFAULT_PAGE_SIZE,
          filters: { q: true, includeDeactivated: false },
        },
      },
      expect.anything(),
    )
    const logged = JSON.stringify(auditLog.mock.calls)
    expect(logged).not.toContain('secretname')
    expect(logged).not.toContain('Ada')
    expect(logged).not.toContain('1973-10-04')
  })

  it('audits the detail with the patient id, slug, and data types, and without demographics or payload text', async () => {
    granted()
    const { app, auditLog } = appFor(caller(), detailDataSource())
    const res = await request(app).get('/api/cdr/noah/patients/patslug')
    expect(res.status).toBe(200)
    expect(res.body.patient.givenName).toBe('Ada')
    expect(auditLog).toHaveBeenCalledWith(
      {
        action: CDR_AUDIT_ACTIONS.noahPatient.read,
        resourceType: 'cdr_patient',
        resourceId: 7,
        details: {
          slug: 'patslug',
          actionCount: 1,
          dataTypes: [256],
        },
      },
      expect.anything(),
    )
    const logged = JSON.stringify(auditLog.mock.calls)
    expect(logged).not.toContain('Ada')
    expect(logged).not.toContain('1973-10-04')
    expect(logged).not.toContain('note')
    expect(logged).not.toContain(NATIONAL_ID_MARKER)
    expect(logged).not.toContain(PHOTO_MARKER)
    expect(JSON.stringify(res.body)).not.toContain('note')
    expect(JSON.stringify(res.body)).not.toContain(NATIONAL_ID_MARKER)
    expect(JSON.stringify(res.body)).not.toContain(PHOTO_MARKER)
  })

  it('returns 403 for the tree expand without the clinical review feature', async () => {
    mockResolve.mockResolvedValue({
      features: ['bullseye.viewer'],
      decisions: {
        'cdr.clinical-review.read': { granted: false, visible: false, reason: 'not-granted' },
        'bullseye.viewer': { granted: true, visible: true },
      },
    })
    const { app } = appFor(caller(), { getRepository: () => ({}) } as unknown as DataSource)
    const res = await request(app).get('/api/cdr/noah/patients/patslug/actions/capslug/tree')
    expect(res.status).toBe(403)
    expect(JSON.stringify(res.body)).not.toContain('note')
    expect(JSON.stringify(res.body)).not.toContain(NATIONAL_ID_MARKER)
    expect(JSON.stringify(res.body)).not.toContain(PHOTO_MARKER)
  })

  it('returns 403 for the tree expand when PHI access is off and the body has no marker', async () => {
    granted()
    const { app } = appFor(
      testPrincipal({
        userId: 2,
        orgId: CALLER_ORG_ID,
        effectiveOrgId: CALLER_ORG_ID,
        canAccessPhi: false,
      }),
      detailDataSource(),
    )
    const res = await request(app).get('/api/cdr/noah/patients/patslug/actions/capslug/tree')
    expect(res.status).toBe(403)
    expect(JSON.stringify(res.body)).not.toContain('note')
    expect(JSON.stringify(res.body)).not.toContain('Ada')
    expect(JSON.stringify(res.body)).not.toContain(NATIONAL_ID_MARKER)
    expect(JSON.stringify(res.body)).not.toContain(PHOTO_MARKER)
  })

  it('expands an action on the same audit path and refuses a crafted cursor', async () => {
    granted()
    const { app, auditLog } = appFor(caller(), detailDataSource())
    const res = await request(app).get('/api/cdr/noah/patients/patslug/actions/capslug/tree')
    expect(res.status).toBe(200)
    expect(JSON.stringify(res.body)).not.toContain('base64')
    expect(JSON.stringify(res.body)).not.toContain(NATIONAL_ID_MARKER)
    expect(JSON.stringify(res.body)).not.toContain(PHOTO_MARKER)
    const inner = await request(app).get(
      `/api/cdr/noah/patients/patslug/actions/capslug/tree?cursor=${encodeURIComponent(res.body.nodes[0].cursor)}`,
    )
    expect(inner.status).toBe(200)
    expect(JSON.stringify(inner.body)).toContain('note')
    expect(JSON.stringify(inner.body)).not.toContain(NATIONAL_ID_MARKER)
    expect(JSON.stringify(inner.body)).not.toContain(PHOTO_MARKER)
    expect(JSON.stringify(auditLog.mock.calls)).not.toContain(NATIONAL_ID_MARKER)
    expect(JSON.stringify(auditLog.mock.calls)).not.toContain(PHOTO_MARKER)
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: CDR_AUDIT_ACTIONS.noahPatient.read,
        resourceType: 'cdr_patient',
        resourceId: 7,
        details: { slug: 'patslug', captureSlug: 'capslug', cutoff: false },
      }),
      expect.anything(),
    )
    const crafted = await request(app).get(
      '/api/cdr/noah/patients/patslug/actions/capslug/tree?cursor=not-a-cursor',
    )
    expect(crafted.status).toBe(400)
    expect(crafted.body.title).toBe('Tree cursor is not valid.')
    expect(JSON.stringify(crafted.body)).not.toContain('note')
    expect(JSON.stringify(crafted.body)).not.toContain(NATIONAL_ID_MARKER)
    expect(JSON.stringify(crafted.body)).not.toContain(PHOTO_MARKER)
    expect(JSON.stringify(auditLog.mock.calls)).not.toContain('note')
    expect(JSON.stringify(auditLog.mock.calls)).not.toContain(NATIONAL_ID_MARKER)
    expect(JSON.stringify(auditLog.mock.calls)).not.toContain(PHOTO_MARKER)
  })

  it('returns 404 for a tree expand outside the effective org', async () => {
    granted()
    const dataSource = {
      getRepository: () => ({
        findOne: async () => null,
        createQueryBuilder: patientDetailQuery(() => null),
        exist: async () => false,
        find: async () => [],
      }),
    } as unknown as DataSource
    const { app } = appFor(caller(), dataSource)
    const res = await request(app).get('/api/cdr/noah/patients/patslug/actions/capslug/tree')
    expect(res.status).toBe(404)
    expect(JSON.stringify(res.body)).not.toContain('note')
    expect(JSON.stringify(res.body)).not.toContain('Other Org')
    expect(JSON.stringify(res.body)).not.toContain(NATIONAL_ID_MARKER)
    expect(JSON.stringify(res.body)).not.toContain(PHOTO_MARKER)
  })

  it('returns the patient record from the key-restricted chart read and never audits its values', async () => {
    granted()
    const { app, auditLog } = appFor(caller(), detailDataSource())
    const res = await request(app).get('/api/cdr/noah/patients/patslug')
    expect(res.status).toBe(200)
    const record = res.body.record as Array<{ field: string; value: unknown }>
    expect(record.find((entry) => entry.field === 'Comment')?.value).toEqual({
      kind: 'text',
      text: 'chart comment text',
    })
    expect(record.find((entry) => entry.field === 'Gender')?.value).toEqual({
      kind: 'enum',
      text: 'Male',
    })
    for (const excluded of ['Ssnumber', 'Photo', 'CreatorUserAccountId']) {
      expect(record.map((entry) => entry.field)).not.toContain(excluded)
    }
    expect(JSON.stringify(auditLog.mock.calls)).not.toContain('chart comment text')
  })

  describe('readable view', () => {
    const path = '/api/cdr/noah/patients/patslug/actions/capslug/readable'

    it('returns 403 without the clinical review feature', async () => {
      mockResolve.mockResolvedValue({
        features: [],
        decisions: {
          'cdr.clinical-review.read': { granted: false, visible: false, reason: 'not-granted' },
        },
      })
      const { app, auditLog } = appFor(caller(), detailDataSource(1))
      const res = await request(app).get(path)
      expect(res.status).toBe(403)
      expect(auditLog).not.toHaveBeenCalledWith(
        expect.objectContaining({ action: CDR_AUDIT_ACTIONS.noahPatient.read }),
        expect.anything(),
      )
    })

    it('returns 403 when canAccessPhi is false', async () => {
      granted()
      const { app, auditLog } = appFor(
        testPrincipal({
          userId: 2,
          orgId: CALLER_ORG_ID,
          effectiveOrgId: CALLER_ORG_ID,
          canAccessPhi: false,
        }),
        detailDataSource(1),
      )
      const res = await request(app).get(path)
      expect(res.status).toBe(403)
      expect(JSON.stringify(res.body)).not.toMatch(/outcome|pointer|Ada/)
      expect(auditLog).not.toHaveBeenCalledWith(
        expect.objectContaining({ action: CDR_AUDIT_ACTIONS.noahPatient.read }),
        expect.anything(),
      )
    })

    it('returns 404 for a patient slug that is not in the effective org', async () => {
      granted()
      const { app } = appFor(caller(), detailDataSource(1))
      const res = await request(app).get(
        '/api/cdr/noah/patients/otherslug/actions/capslug/readable',
      )
      expect(res.status).toBe(404)
      expect(JSON.stringify(res.body)).not.toContain('capslug')
    })

    it('returns 400 for a malformed capture slug', async () => {
      granted()
      const { app } = appFor(caller(), detailDataSource(1))
      const res = await request(app).get('/api/cdr/noah/patients/patslug/actions/bad-slug/readable')
      expect(res.status).toBe(400)
    })

    it('returns 404 for a capture that is not on a live locator for this patient', async () => {
      granted()
      const { app } = appFor(caller(), detailDataSource(1))
      const res = await request(app).get('/api/cdr/noah/patients/patslug/actions/othercap/readable')
      expect(res.status).toBe(404)
    })

    it('points an audiogram at the existing chart surface and audits slugs and outcome only', async () => {
      granted()
      const loadPayload = vi.fn()
      const { app, auditLog } = appFor(caller(), detailDataSource(1, loadPayload))
      const res = await request(app).get(path)
      expect(res.status).toBe(200)
      expect(noahActionReadableResponseSchema.parse(res.body)).toEqual({
        captureSlug: 'capslug',
        outcome: {
          kind: 'view',
          family: 'existing_surface',
          title: 'Audiogram',
          sections: [{ kind: 'pointer', surface: 'audiogram' }],
          notShown: { unregistered: 0, unparsed: 0 },
        },
      })
      expect(loadPayload).not.toHaveBeenCalled()
      expect(auditLog).toHaveBeenCalledWith(
        {
          action: CDR_AUDIT_ACTIONS.noahPatient.read,
          resourceType: 'cdr_patient',
          resourceId: 7,
          details: {
            slug: 'patslug',
            captureSlug: 'capslug',
            family: 'existing_surface',
            outcome: 'view',
          },
        },
        expect.anything(),
      )
    })

    it('does not display a record type with no view, and never loads or returns its payload', async () => {
      granted()
      const loadPayload = vi.fn()
      const { app, auditLog } = appFor(caller(), detailDataSource(256, loadPayload))
      const res = await request(app).get(path)
      expect(res.status).toBe(200)
      expect(res.body).toEqual({
        captureSlug: 'capslug',
        outcome: { kind: 'not_displayed', reason: 'no_view_for_record' },
      })
      expect(loadPayload).not.toHaveBeenCalled()
      expect(JSON.stringify(res.body)).not.toMatch(/rawPayload|note|Journal/)
      expect(auditLog.mock.calls[0]?.[0]?.details).toEqual({
        slug: 'patslug',
        captureSlug: 'capslug',
        family: null,
        outcome: 'not_displayed',
      })
    })

    it('reads a family code through the record forest and audits the family, not the values', async () => {
      granted()
      const loadPayload = vi.fn()
      const xml =
        '<AcousticImpedanceCompleteMeasurement><TympanogramTest><EarSide>Left</EarSide>' +
        '<TestUnnamedValue>UNNAMED-MARKER</TestUnnamedValue></TympanogramTest>' +
        '</AcousticImpedanceCompleteMeasurement>'
      const { app, auditLog } = appFor(caller(), detailDataSource(15, loadPayload, xml))
      const res = await request(app).get(path)
      expect(res.status).toBe(200)
      const body = noahActionReadableResponseSchema.parse(res.body)
      expect(body.outcome).toMatchObject({
        kind: 'view',
        family: 'admittance',
        title: 'Admittance, left ear',
        notShown: { unregistered: 1, unparsed: 0 },
      })
      expect(loadPayload).toHaveBeenCalledTimes(1)
      expect(JSON.stringify(res.body)).not.toMatch(/UNNAMED-MARKER|TestUnnamedValue|rawPayload/)
      expect(auditLog.mock.calls[0]?.[0]?.details).toEqual({
        slug: 'patslug',
        captureSlug: 'capslug',
        family: 'admittance',
        outcome: 'view',
      })
      expect(JSON.stringify(auditLog.mock.calls)).not.toMatch(/Left|UNNAMED-MARKER/)
    })
  })
})
