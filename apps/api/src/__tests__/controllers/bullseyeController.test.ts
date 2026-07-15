import type { Request, Response } from 'express'
import type { DataSource, Repository } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrPatientMeasure } from '../../entities/CdrPatientMeasure'
import {
  AUDIT_ACTION_FITTING_DATA_VIEW,
  createBullseyeController,
} from '../../controllers/bullseyeController'
import { prototypeBullseyeMeasurements } from '../../services/bullseye/bullseyeEngine'
import { toEarFreqMap } from '../../services/bullseye/bullseyeMeasureExtract'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

const recordAuditEventMock = vi.fn().mockResolvedValue(undefined)

vi.mock('../../services/audit/recordAuditEvent', () => ({
  recordAuditEvent: (...args: unknown[]) => recordAuditEventMock(...args),
}))

function makeRes(): { res: Response; bag: { body?: unknown; status?: number } } {
  const bag: { body?: unknown; status?: number } = {}
  const res = {
    status(c: number) {
      bag.status = c
      return this
    },
    type() {
      return this
    },
    json(b: unknown) {
      bag.body = b
      return this
    },
  } as unknown as Response
  return { res, bag }
}

function makeReq(principal: Principal, body: unknown): Request {
  return { principal, body } as unknown as Request
}

describe('bullseyeController', () => {
  const patientRepo = {
    findOne: vi.fn(),
  } as unknown as Repository<CdrPatient>
  const measureRepo = {
    findOne: vi.fn(),
    find: vi.fn(),
  } as unknown as Repository<CdrPatientMeasure>

  const dataSource = {
    getRepository: vi.fn((entity: unknown) => {
      if (entity === CdrPatient) return patientRepo
      if (entity === CdrPatientMeasure) return measureRepo
      throw new Error('unexpected entity')
    }),
  } as unknown as DataSource

  const controller = createBullseyeController(dataSource)

  beforeEach(() => {
    vi.clearAllMocks()
    measureRepo.find = vi.fn().mockResolvedValue([])
  })

  it('rejects config overrides from non-operators', async () => {
    const { res, bag } = makeRes()
    const p = testPrincipal({ userId: 1, orgId: 10, canAccessPhi: true })
    await controller.compute(
      makeReq(p, {
        patientSlug: 'patient-1',
        audgMeasureSlug: 'audg-1',
        remsMeasureSlug: 'rems-1',
        config: { rings: 2 },
      }),
      res,
      vi.fn(),
    )
    expect(bag.status).toBe(403)
  })

  it('audits fitting-data preview and computes bullseye for valid measures', async () => {
    patientRepo.findOne = vi.fn().mockResolvedValue({ id: 42, slug: 'patient-1' })
    measureRepo.findOne = vi.fn().mockImplementation(({ where }: { where: { slug: string } }) => {
      if (where.slug === 'audg-1') {
        return {
          slug: 'audg-1',
          typeCode: 'AUDG',
          data: {
            noahStandardVersion: '501',
            ears: [
              {
                earSide: 'left',
                stimulusOutput: 'AC',
                tonePoints: [{ frequencyHz: 1000, levelDb: 25, status: 'normal', masked: false }],
              },
            ],
          },
        }
      }
      if (where.slug === 'rems-1') {
        return {
          slug: 'rems-1',
          typeCode: 'REMS',
          visitId: null,
          data: {
            noahStandardVersion: '500',
            earSide: 'left',
            targetGains: [{ frequencyHz: 1000, levelDb: 13.9 }],
            signalLevelDbSpl: 65,
            curves: [
              {
                kind: 'unaided',
                points: [{ frequencyHz: 1000, levelDb: 54, inputDb: 54.3, outputDb: 54 }],
              },
              {
                kind: 'aided',
                signalLevelDbSpl: 65,
                points: [{ frequencyHz: 1000, levelDb: 60.3, inputDb: 54, outputDb: 60.3 }],
              },
            ],
          },
        }
      }
      return null
    })

    const { res, bag } = makeRes()
    const p = testPrincipal({
      userId: 1,
      orgId: 10,
      canAccessPhi: true,
      homeIsAdmin: true,
      homeOrgType: 0,
    })
    const requestBody = {
      patientSlug: 'patient-1',
      audgMeasureSlug: 'audg-1',
      remsMeasureSlug: 'rems-1',
      config: { rings: 2, breakpoints: [3, 8] },
    }

    await controller.preview(makeReq(p, requestBody), res, vi.fn())
    expect(recordAuditEventMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: AUDIT_ACTION_FITTING_DATA_VIEW,
        resourceType: 'cdr_patient',
        resourceId: 42,
        details: { surface: 'fitting-viewer' },
      }),
    )

    await controller.compute(makeReq(p, requestBody), res, vi.fn())
    expect(bag.status).toBeUndefined()
    expect(bag.body).toMatchObject({
      chart: { rings: 2, breakpoints: [3, 8] },
    })
  })

  it('simulates bullseye from manual measurements', async () => {
    const proto = prototypeBullseyeMeasurements()
    const measurements = {
      audiogram: toEarFreqMap(proto.audiogram),
      targetRem: toEarFreqMap(proto.targetRem),
      actualRem: toEarFreqMap(proto.actualRem),
    }

    const { res, bag } = makeRes()
    const p = testPrincipal({ userId: 1, orgId: 10 })
    await controller.simulate(makeReq(p, { measurements }), res, vi.fn())

    expect(bag.status).toBeUndefined()
    expect(bag.body).toMatchObject({
      highlight: { bandId: 'high', sign: 'under' },
    })
  })
})
