import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { testPrincipal } from '../../__tests__/testPrincipal'
import type * as vcpPlanService from '../../services/vcp/vcpPlanService'
import { VcpPlanForbiddenError } from '../../services/vcp/vcpPlanService'

const createFromBreakout = vi.fn()
const createUnit = vi.fn()

vi.mock('../../services/authz/resolveNonclinicalScope', () => ({
  assertUnrestrictedNonclinical: vi.fn(async () => true),
}))

vi.mock('../../services/vcp/vcpPlanService', async (importOriginal) => {
  const actual = await importOriginal<typeof vcpPlanService>()
  return {
    ...actual,
    createVcpPlanService: () => ({
      createFromBreakout,
      createUnit,
    }),
  }
})

import { createVcpPlanController } from '../vcpPlanController'

function makeRes(): { res: Response; bag: { body?: unknown; status?: number; type?: string } } {
  const bag: { body?: unknown; status?: number; type?: string } = {}
  const res = {
    status(c: number) {
      bag.status = c
      return this
    },
    type(t: string) {
      bag.type = t
      return this
    },
    json(b: unknown) {
      bag.body = b
      return this
    },
  } as unknown as Response
  return { res, bag }
}

describe('vcpPlanController bind forbidden mapping', () => {
  beforeEach(() => {
    createFromBreakout.mockReset()
    createUnit.mockReset()
  })

  it('maps VcpPlanForbiddenError to /problems/forbidden, not cross-org-denied', async () => {
    createFromBreakout.mockRejectedValue(
      new VcpPlanForbiddenError('Target organization is outside operational scope'),
    )
    const controller = createVcpPlanController({} as DataSource)
    const { res, bag } = makeRes()
    const req = {
      principal: testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 }),
      body: { name: 'From actuals', actualsHorizon: 'T12', startDate: '2027-03-01' },
    } as unknown as Request

    await controller.fromBreakout(req, res, vi.fn())

    expect(bag.status).toBe(403)
    const body = bag.body as { type: string; title: string }
    expect(body.type).toBe('/problems/forbidden')
    expect(body.title).toBe('Target organization is outside operational scope')
    expect(body.type).not.toContain('cross-org-denied')
  })

  it('rejects from-breakout without startDate at the schema (400)', async () => {
    const controller = createVcpPlanController({} as DataSource)
    const { res, bag } = makeRes()
    const req = {
      principal: testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 }),
      body: { name: 'From actuals', actualsHorizon: 'T12' },
    } as unknown as Request

    await controller.fromBreakout(req, res, vi.fn())

    expect(bag.status).toBe(400)
    expect(createFromBreakout).not.toHaveBeenCalled()
  })

  it('maps createUnit VcpPlanForbiddenError to /problems/forbidden, not cross-org-denied', async () => {
    createUnit.mockRejectedValue(
      new VcpPlanForbiddenError('Target organization is outside operational scope'),
    )
    const controller = createVcpPlanController({} as DataSource)
    const { res, bag } = makeRes()
    const req = {
      principal: testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 }),
      params: { slug: 'plan-abc' },
      body: { label: 'Other practice', targetOrgId: 999 },
    } as unknown as Request

    await controller.createUnit(req, res, vi.fn())

    expect(bag.status).toBe(403)
    const body = bag.body as { type: string; title: string }
    expect(body.type).toBe('/problems/forbidden')
    expect(body.title).toBe('Target organization is outside operational scope')
    expect(body.type).not.toContain('cross-org-denied')
  })
})
