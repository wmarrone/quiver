import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { testPrincipal } from '../../__tests__/testPrincipal'
import { DEFAULT_INPUTS } from '../../services/archimedes/defaults'
import { createVcpPlanController } from '../vcpPlanController'

vi.mock('../../services/authz/resolveNonclinicalScope', () => ({
  assertUnrestrictedNonclinical: vi.fn(async () => true),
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

function hugeMonthly(): Record<string, { outputs: { revenuePriv: number } }> {
  const monthly: Record<string, { outputs: { revenuePriv: number } }> = {}
  for (let i = 0; i < 121; i++) {
    const year = 2020 + Math.floor(i / 12)
    const month = (i % 12) + 1
    monthly[`${year}-${String(month).padStart(2, '0')}`] = { outputs: { revenuePriv: 1 } }
  }
  return monthly
}

describe('vcpPlanController monthly schema', () => {
  it('rejects a monthly map larger than 120 keys', async () => {
    const controller = createVcpPlanController({} as DataSource)
    const { res, bag } = makeRes()
    const req = {
      principal: testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 }),
      body: {
        name: 'Too many months',
        startDate: '2027-03-01',
        defaultModel: {
          base: DEFAULT_INPUTS,
          activeScenarioId: 'goal',
          scenarios: [
            {
              id: 'goal',
              name: 'Goal',
              color: '#047857',
              vals: {},
              monthly: hugeMonthly(),
            },
          ],
        },
      },
    } as unknown as Request
    await controller.create(req, res, vi.fn())
    expect(bag.status).toBe(400)
  })

  it('rejects negative committed revenue', async () => {
    const controller = createVcpPlanController({} as DataSource)
    const { res, bag } = makeRes()
    const req = {
      principal: testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 }),
      body: {
        name: 'Negative',
        startDate: '2027-03-01',
        defaultModel: {
          base: DEFAULT_INPUTS,
          activeScenarioId: 'goal',
          scenarios: [
            {
              id: 'goal',
              name: 'Goal',
              color: '#047857',
              vals: {},
              monthly: { '2027-06': { outputs: { revenuePriv: -1 } } },
            },
          ],
        },
      },
    } as unknown as Request
    await controller.create(req, res, vi.fn())
    expect(bag.status).toBe(400)
  })
})
