import type { Request, Response } from 'express'
import type { DataSource, Repository } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrPatientMeasure } from '../../entities/CdrPatientMeasure'
import { createArrowSpeechIndexController } from '../../controllers/arrowSpeechIndexController'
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

const sampleAudg = {
  noahStandardVersion: '501',
  ears: [
    {
      earSide: 'left',
      stimulusOutput: 'AC',
      tonePoints: [
        { frequencyHz: 250, levelDb: 25, status: 'normal', masked: false },
        { frequencyHz: 500, levelDb: 30, status: 'normal', masked: false },
        { frequencyHz: 1000, levelDb: 40, status: 'normal', masked: false },
        { frequencyHz: 2000, levelDb: 50, status: 'normal', masked: false },
        { frequencyHz: 4000, levelDb: 60, status: 'normal', masked: false },
        { frequencyHz: 8000, levelDb: 65, status: 'normal', masked: false },
      ],
    },
    {
      earSide: 'right',
      stimulusOutput: 'AC',
      tonePoints: [
        { frequencyHz: 250, levelDb: 30, status: 'normal', masked: false },
        { frequencyHz: 500, levelDb: 35, status: 'normal', masked: false },
        { frequencyHz: 1000, levelDb: 45, status: 'normal', masked: false },
        { frequencyHz: 2000, levelDb: 55, status: 'normal', masked: false },
        { frequencyHz: 4000, levelDb: 65, status: 'normal', masked: false },
        { frequencyHz: 8000, levelDb: 70, status: 'normal', masked: false },
      ],
    },
  ],
}

const sampleRems = {
  noahStandardVersion: '500',
  earSide: 'left',
  targetGains: [
    { frequencyHz: 1000, levelDb: 15.6 },
    { frequencyHz: 2000, levelDb: 35.6 },
    { frequencyHz: 4000, levelDb: 41.4 },
  ],
  curves: [
    {
      kind: 'aided',
      signalLevelDbSpl: 65,
      points: [
        { frequencyHz: 1000, inputDb: 65, outputDb: 71.6 },
        { frequencyHz: 2000, inputDb: 65, outputDb: 75.5 },
        { frequencyHz: 4000, inputDb: 65, outputDb: 62.3 },
      ],
    },
    {
      kind: 'unaided',
      signalLevelDbSpl: 65,
      points: [
        { frequencyHz: 1000, inputDb: 65, outputDb: 55 },
        { frequencyHz: 2000, inputDb: 65, outputDb: 50 },
        { frequencyHz: 4000, inputDb: 65, outputDb: 45 },
      ],
    },
  ],
}

describe('arrowSpeechIndexController', () => {
  const patientRepo = {
    findOne: vi.fn(),
  } as unknown as Repository<CdrPatient>
  const measureRepo = {
    findOne: vi.fn(),
    find: vi.fn(),
    createQueryBuilder() {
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
        getOne: async () => {
          const row = (await measureRepo.findOne({
            where: { slug: params.slug },
          } as never)) as { deactivatedAt?: Date | null } | null
          if (row != null && row.deactivatedAt != null) return null
          return row
        },
      }
      return qb
    },
  } as unknown as Repository<CdrPatientMeasure>

  const dataSource = {
    getRepository: vi.fn((entity: unknown) => {
      if (entity === CdrPatient) return patientRepo
      if (entity === CdrPatientMeasure) return measureRepo
      throw new Error('unexpected entity')
    }),
  } as unknown as DataSource

  const controller = createArrowSpeechIndexController(dataSource)

  beforeEach(() => {
    vi.clearAllMocks()
    measureRepo.find = vi.fn().mockResolvedValue([])
    patientRepo.findOne = vi.fn().mockResolvedValue({ id: 42, slug: 'patient-1' })
    measureRepo.findOne = vi.fn().mockImplementation(({ where }: { where: { slug: string } }) => {
      if (where.slug === 'audg-1') {
        return { slug: 'audg-1', typeCode: 'AUDG', data: sampleAudg, observedAt: new Date() }
      }
      if (where.slug === 'rems-1') {
        return {
          slug: 'rems-1',
          typeCode: 'REMS',
          visitId: null,
          data: sampleRems,
          observedAt: new Date(),
        }
      }
      return null
    })
  })

  it('rejects principals without PHI access', async () => {
    const { res, bag } = makeRes()
    const p = testPrincipal({ userId: 1, orgId: 10, canAccessPhi: false })
    await controller.compute(
      makeReq(p, {
        patientSlug: 'patient-1',
        audgMeasureSlug: 'audg-1',
        remsMeasureSlug: 'rems-1',
      }),
      res,
      vi.fn(),
    )
    expect(bag.status).toBe(403)
  })

  it('computes Arrow Speech Index without writing a duplicate audit event', async () => {
    const { res, bag } = makeRes()
    const p = testPrincipal({ userId: 1, orgId: 10, canAccessPhi: true })
    await controller.compute(
      makeReq(p, {
        patientSlug: 'patient-1',
        audgMeasureSlug: 'audg-1',
        remsMeasureSlug: 'rems-1',
      }),
      res,
      vi.fn(),
    )

    expect(bag.status).toBeUndefined()
    const body = bag.body as { conditions: { unaided: { available: boolean } } }
    expect(body.conditions.unaided.available).toBe(true)
    expect(recordAuditEventMock).not.toHaveBeenCalled()
  })

  it('simulates Arrow Speech Index from manual measurement maps without PHI access', async () => {
    const { res, bag } = makeRes()
    const p = testPrincipal({ userId: 1, orgId: 10, canAccessPhi: false })
    const earMap = (values: Record<string, number>) => ({
      left: values,
      right: values,
    })

    await controller.simulate(
      makeReq(p, {
        measurements: {
          audiogram: earMap({
            '250': 25,
            '500': 30,
            '1000': 40,
            '2000': 50,
            '4000': 60,
            '8000': 65,
          }),
          targetRem: earMap({ '500': 10, '1000': 15, '2000': 25, '4000': 30 }),
          actualRem: earMap({ '500': 8, '1000': 13, '2000': 20, '4000': 24 }),
        },
      }),
      res,
      vi.fn(),
    )

    expect(bag.status).toBeUndefined()
    const body = bag.body as {
      conditions: {
        unaided: { available: boolean }
        aidedToTarget: { available: boolean }
        actualAided: { available: boolean }
      }
    }
    expect(body.conditions.unaided.available).toBe(true)
    expect(body.conditions.aidedToTarget.available).toBe(true)
    expect(body.conditions.actualAided.available).toBe(true)
    expect(recordAuditEventMock).not.toHaveBeenCalled()
  })
})
