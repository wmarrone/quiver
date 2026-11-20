import type { Response } from 'express'
import { describe, expect, it } from 'vitest'
import { createSunoSidecarClinicController } from '../sunoSidecarClinicController'

function mockRes(): Response & { statusCode: number; body: unknown } {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code
      return res
    },
    type() {
      return res
    },
    json(body: unknown) {
      res.body = body
      return res
    },
  }
  return res as unknown as Response & { statusCode: number; body: unknown }
}

describe('GET /api/suno/sidecar/clinic', () => {
  const controller = createSunoSidecarClinicController({} as never)

  it('rejects a missing session before looking up a clinic', async () => {
    const res = mockRes()
    await controller.clinic(
      { principal: null, query: { ehrClinicId: 'clinic-1' } } as never,
      res,
      () => undefined,
    )
    expect(res.statusCode).toBe(401)
  })

  it('rejects a missing clinic id', async () => {
    const res = mockRes()
    await controller.clinic(
      { principal: { homeOrgId: 1, homeIsAdmin: false, homeOrgType: 1 }, query: {} } as never,
      res,
      () => undefined,
    )
    expect(res.statusCode).toBe(400)
  })
})
