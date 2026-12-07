import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrPatientMeasure } from '../../entities/CdrPatientMeasure'
import { CdrPatientPolicy } from '../../entities/CdrPatientPolicy'
import { CdrSourceCapture } from '../../entities/CdrSourceCapture'
import { createCdrPatientController } from '../cdrPatientController'
import { testPrincipal } from '../../__tests__/testPrincipal'
import type { PlatformSettingsService } from '../../services/platformSettings/PlatformSettingsService'

function makeRes() {
  const state = { status: 200, body: undefined as unknown }
  const res = {
    status(code: number) {
      state.status = code
      return this
    },
    type() {
      return this
    },
    json(payload: unknown) {
      state.body = payload
      return this
    },
  } as unknown as Response
  return { res, state }
}

const SYNTHETIC_PATIENT_SLUG = 'a1b2c3d4e5f6g7h8i9j0k'

function buildPatientDataSource() {
  const now = new Date('2026-12-01T00:00:00.000Z')
  const patient = {
    id: 42,
    slug: SYNTHETIC_PATIENT_SLUG,
    orgId: 10,
    givenName: 'Jane',
    familyName: 'Synthetic',
    middleName: null,
    preferredName: null,
    displayFullName: 'Jane Synthetic',
    dateOfBirth: '1960-04-12',
    sex: null,
    gender: null,
    email: null,
    phone: null,
    addressLine1: null,
    addressLine2: null,
    city: null,
    state: null,
    postalCode: null,
    country: null,
    ehrId: '1001',
    ehrUpdatedAt: now,
    preferredClinicEhrId: null,
    preferredProviderEhrId: null,
    sourceCaptureId: null,
    mergedIntoPatientId: null,
    noahPatientGuid: null,
    noahDeletedAt: null,
    deactivatedAt: null,
    createdAt: now,
    updatedAt: now,
  }

  const emptyQb = () => ({
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    take: vi.fn().mockReturnThis(),
    getMany: vi.fn().mockResolvedValue([]),
  })

  const getRepository = vi.fn((entity: unknown) => {
    if (entity === CdrPatient) {
      return { findOne: vi.fn().mockResolvedValue(patient) }
    }
    if (entity === CdrPatientPolicy) {
      return { find: vi.fn().mockResolvedValue([]) }
    }
    if (entity === CdrPatientMeasure) {
      return { createQueryBuilder: () => emptyQb() }
    }
    if (entity === CdrSourceCapture) {
      return { findBy: vi.fn().mockResolvedValue([]) }
    }
    return { findOne: vi.fn().mockResolvedValue(null), findBy: vi.fn().mockResolvedValue([]) }
  })

  return { getRepository } as unknown as DataSource
}

describe('cdrPatientController.get patientIntakeViewEnabled kill switch (QVR-45 / BH45P-2)', () => {
  it('returns patientIntakeViewEnabled: false when the DB-only setting is off', async () => {
    const platformSettings = {
      getPatientIntakeViewEnabled: vi.fn().mockResolvedValue(false),
    } as unknown as PlatformSettingsService

    const controller = createCdrPatientController({
      dataSource: buildPatientDataSource(),
      encryptedFields: {} as never,
      platformSettings,
    })

    const { res, state } = makeRes()
    await controller.get(
      {
        principal: testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10, canAccessPhi: true }),
        params: { slug: SYNTHETIC_PATIENT_SLUG },
        audit: { log: vi.fn().mockResolvedValue(undefined) },
      } as unknown as Request,
      res,
      vi.fn(),
    )

    expect(state.status).toBe(200)
    expect((state.body as { patientIntakeViewEnabled?: boolean }).patientIntakeViewEnabled).toBe(
      false,
    )
    expect(platformSettings.getPatientIntakeViewEnabled).toHaveBeenCalledTimes(1)
  })

  it('returns patientIntakeViewEnabled: true when the DB-only setting is on', async () => {
    const platformSettings = {
      getPatientIntakeViewEnabled: vi.fn().mockResolvedValue(true),
    } as unknown as PlatformSettingsService

    const controller = createCdrPatientController({
      dataSource: buildPatientDataSource(),
      encryptedFields: {} as never,
      platformSettings,
    })

    const { res, state } = makeRes()
    await controller.get(
      {
        principal: testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10, canAccessPhi: true }),
        params: { slug: SYNTHETIC_PATIENT_SLUG },
        audit: { log: vi.fn().mockResolvedValue(undefined) },
      } as unknown as Request,
      res,
      vi.fn(),
    )

    expect(state.status).toBe(200)
    expect((state.body as { patientIntakeViewEnabled?: boolean }).patientIntakeViewEnabled).toBe(
      true,
    )
  })
})
