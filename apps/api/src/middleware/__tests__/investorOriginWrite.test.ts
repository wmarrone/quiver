import type { Request, Response } from 'express'
import { describe, expect, it } from 'vitest'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { testPrincipal } from '../../__tests__/testPrincipal'
import {
  createInvestorOriginWriteMiddleware,
  isNonPersistingMutation,
} from '../investorOriginWrite'

function run(
  method: string,
  path: string,
  principal: ReturnType<typeof testPrincipal> | undefined,
) {
  const mw = createInvestorOriginWriteMiddleware()
  let status = 0
  let nexted = false
  const req = { method, originalUrl: path, principal } as unknown as Request
  const res = {
    status(code: number) {
      status = code
      return this
    },
    type() {
      return this
    },
    json() {
      return this
    },
  } as unknown as Response
  mw(req, res, () => {
    nexted = true
  })
  return { status, nexted }
}

describe('investor origin write middleware', () => {
  const investor = testPrincipal({
    userId: 1,
    orgId: 1,
    homeOrgType: ORG_TYPE_BY_KEY.get('investor')!.code,
  })
  const network = testPrincipal({
    userId: 2,
    orgId: 2,
    homeOrgType: ORG_TYPE_BY_KEY.get('network')!.code,
  })

  it('blocks an investor business write and lets a simulation through', () => {
    expect(isNonPersistingMutation('/api/archimedes/simulate')).toBe(true)
    expect(isNonPersistingMutation('/api/contacts')).toBe(false)
    expect(run('POST', '/api/contacts', investor)).toMatchObject({ status: 403, nexted: false })
    expect(run('POST', '/api/vcp/plans/demo/status', investor)).toMatchObject({
      status: 403,
      nexted: false,
    })
    expect(run('DELETE', '/api/users/demo', investor)).toMatchObject({ status: 403, nexted: false })
    expect(run('POST', '/api/archimedes/simulate', investor)).toMatchObject({
      status: 0,
      nexted: true,
    })
    expect(run('GET', '/api/contacts', investor)).toMatchObject({ status: 0, nexted: true })
    expect(run('POST', '/api/contacts', network)).toMatchObject({ status: 0, nexted: true })
    expect(run('POST', '/api/me/assistant-grant/disconnect', investor)).toMatchObject({
      status: 0,
      nexted: true,
    })
    expect(run('POST', '/api/me/profile', investor)).toMatchObject({ status: 403, nexted: false })
  })

  it('blocks a switched stakeholder subtree and keeps the network home writable', () => {
    const switched = testPrincipal({
      userId: 2,
      orgId: 2,
      homeOrgType: ORG_TYPE_BY_KEY.get('network')!.code,
      stakeholderEntry: true,
    })
    expect(run('PATCH', '/api/vendors/demo', switched).nexted).toBe(false)
    expect(run('POST', '/api/me/assistant-grant/disconnect', switched).nexted).toBe(true)
    expect(run('DELETE', '/api/me/assistant-grant', switched).nexted).toBe(false)
    expect(run('POST', '/api/documents', network).nexted).toBe(true)
  })
})
