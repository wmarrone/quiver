import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { testPrincipal } from '../../__tests__/testPrincipal'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrPatient } from '../../entities/CdrPatient'
import { OrgEhrConnection } from '../../entities/OrgEhrConnection'
import { createCdrPatientController } from '../cdrPatientController'

const runClinicalMeasuresForPatient = vi.fn()
const runClinicalMeasuresBackfill = vi.fn()

vi.mock('../../services/cdr/CdrHarvestService', () => ({
  CdrHarvestService: class {
    runClinicalMeasuresForPatient = (...args: unknown[]) => runClinicalMeasuresForPatient(...args)
    runClinicalMeasuresBackfill = (...args: unknown[]) => runClinicalMeasuresBackfill(...args)
  },
}))

function makeRes(): { res: Response; body: { current: unknown }; status: { current: number } } {
  const body = { current: undefined as unknown }
  const status = { current: 200 }
  const res = {
    status(code: number) {
      status.current = code
      return this
    },
    type() {
      return this
    },
    json(payload: unknown) {
      body.current = payload
      return this
    },
  } as unknown as Response
  return { res, body, status }
}

describe('cdrPatientController syncClinicalMeasures gate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('per-patient clinical measures while ungated returns 422 before try and never 409', async () => {
    runClinicalMeasuresForPatient.mockResolvedValue({ runSlug: 'should-not-run' })
    const patient = { id: 7, slug: 'patslug1234567890123456', ehrId: '9', orgId: 2 }
    const ds = {
      getRepository: (entity: unknown) => {
        if (entity === CdrPatient) {
          return { findOne: vi.fn().mockResolvedValue(patient) }
        }
        if (entity === OrgEhrConnection) {
          return { findOne: vi.fn().mockResolvedValue({ patientCsvImportedAt: null }) }
        }
        throw new Error(`unexpected ${String(entity)}`)
      },
    } as unknown as DataSource
    const c = createCdrPatientController({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })
    const { res, body, status } = makeRes()
    const req = {
      params: { slug: 'patslug1234567890123456' },
      principal: testPrincipal({ userId: 1, orgId: 2, effectiveOrgId: 2 }),
    } as unknown as Request

    await c.syncClinicalMeasures(req, res, vi.fn())

    expect(status.current).toBe(422)
    expect(body.current).toEqual(
      expect.objectContaining({
        title: 'Patient CSV has not been imported',
        status: 422,
        type: '/problems/validation-failed',
      }),
    )
    expect(runClinicalMeasuresForPatient).not.toHaveBeenCalled()
    expect(runClinicalMeasuresBackfill).not.toHaveBeenCalled()
  })

  it('syncs one patient through the live harvest and does not start the backfill', async () => {
    runClinicalMeasuresForPatient.mockResolvedValue({ runSlug: 'patient-run' })
    const patient = { id: 7, slug: 'patslug1234567890123456', ehrId: '9', orgId: 2 }
    const ds = {
      getRepository: (entity: unknown) => {
        if (entity === CdrPatient) {
          return { findOne: vi.fn().mockResolvedValue(patient) }
        }
        if (entity === OrgEhrConnection) {
          return {
            findOne: vi.fn().mockResolvedValue({
              patientCsvImportedAt: new Date('2026-08-20T00:00:00.000Z'),
            }),
          }
        }
        throw new Error(`unexpected ${String(entity)}`)
      },
    } as unknown as DataSource
    const c = createCdrPatientController({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })
    const { res, status } = makeRes()
    await c.syncClinicalMeasures(
      {
        params: { slug: 'patslug1234567890123456' },
        principal: testPrincipal({ userId: 1, orgId: 2, effectiveOrgId: 2 }),
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(status.current).toBe(202)
    expect(runClinicalMeasuresForPatient).toHaveBeenCalledWith(2, 7, 1)
    expect(runClinicalMeasuresBackfill).not.toHaveBeenCalled()
  })

  it('getClinicalMeasuresSyncRun copies omitted as a sibling of the still-array', async () => {
    const findOne = vi.fn().mockResolvedValue({
      slug: 'runslug12345678901234567',
      status: 'succeeded',
      finishedAt: new Date('2026-09-01T01:00:00.000Z'),
      errorsSummary: {
        patient_measure_patients: [
          {
            patientEhrId: '9',
            noahSessionsPatientEhrId: '9',
            sessions: 2,
            actionsSeen: 2,
            actionsProjectable: 2,
            measuresWritten: 1,
            devicesEnriched: 0,
            skipped: 0,
            decodeFailures: 0,
            status: 'ok',
          },
        ],
        truncated: true,
        omitted: 7,
      },
    })
    const ds = {
      getRepository: (entity: unknown) => {
        if (entity === CdrIngestionRun) return { findOne }
        throw new Error(`unexpected ${String(entity)}`)
      },
    } as unknown as DataSource
    const c = createCdrPatientController({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })
    const { res, body, status } = makeRes()
    await c.getClinicalMeasuresSyncRun(
      {
        params: { runSlug: 'runslug12345678901234567' },
        principal: testPrincipal({ userId: 1, orgId: 2, effectiveOrgId: 2 }),
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(status.current).toBe(200)
    expect(body.current).toEqual(
      expect.objectContaining({
        patientMeasurePatients: [expect.objectContaining({ patientEhrId: '9' })],
        patientMeasurePatientsOmitted: 7,
      }),
    )
    expect(
      Array.isArray((body.current as { patientMeasurePatients: unknown }).patientMeasurePatients),
    ).toBe(true)
  })
})
