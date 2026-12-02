import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { testPrincipal } from '../../__tests__/testPrincipal'
import { CDR_AUDIT_ACTIONS } from '../../audit/cdrAuditActions'
import { createCdrPatientController } from '../cdrPatientController'

function makeQb() {
  const qb: Record<string, unknown> = {}
  const self = () => qb
  for (const method of ['where', 'andWhere', 'orderBy', 'addOrderBy', 'skip', 'take']) {
    qb[method] = vi.fn(self)
  }
  qb.clone = vi.fn(() => ({ getCount: vi.fn(async () => 0) }))
  qb.getMany = vi.fn(async () => [])
  return qb
}

function makeRes(): Response {
  return {
    status() {
      return this
    },
    type() {
      return this
    },
    json() {
      return this
    },
  } as unknown as Response
}

describe('CDR patient list sidecar audit marker (BH243R-7, QVR-243-AC5c)', () => {
  const controller = createCdrPatientController({
    dataSource: {
      getRepository: () => ({ createQueryBuilder: () => makeQb() }),
    } as unknown as DataSource,
    encryptedFields: {} as never,
    platformSettings: {} as never,
  })

  it('logs details.client = "sidecar" when query client equals exact literal "sidecar"', async () => {
    const log = vi.fn(async () => undefined)
    await controller.list(
      {
        principal: testPrincipal({ userId: 7, orgId: 42 }),
        query: { ehrId: '9000001', client: 'sidecar' },
        audit: { log },
      } as unknown as Request,
      makeRes(),
      vi.fn(),
    )

    expect(log).toHaveBeenCalledTimes(1)
    const [entry] = log.mock.calls[0] as unknown as [
      { action: string; resourceType: string; details: Record<string, unknown> },
    ]
    expect(entry.action).toBe(CDR_AUDIT_ACTIONS.patient.list)
    expect(entry.resourceType).toBe('cdr_patient')
    expect(entry.details.client).toBe('sidecar')
    expect(entry.details.filters).toMatchObject({ ehrId: true })
  })

  it('omits details.client when client query parameter is absent or arbitrary', async () => {
    for (const query of [
      { ehrId: '9000001' },
      { ehrId: '9000001', client: 'web' },
      { ehrId: '9000001', client: 'SIDECAR' },
      { ehrId: '9000001', client: 'sidecar-extra' },
      { ehrId: '9000001', client: ['sidecar', 'other'] },
    ]) {
      const log = vi.fn(async () => undefined)
      await controller.list(
        {
          principal: testPrincipal({ userId: 7, orgId: 42 }),
          query,
          audit: { log },
        } as unknown as Request,
        makeRes(),
        vi.fn(),
      )

      expect(log).toHaveBeenCalledTimes(1)
      const [entry] = log.mock.calls[0] as unknown as [{ details: Record<string, unknown> }]
      expect('client' in entry.details).toBe(false)
    }
  })
})
