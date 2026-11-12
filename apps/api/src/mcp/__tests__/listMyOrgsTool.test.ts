import type { IncomingMessage, ServerResponse } from 'node:http'
import { describe, expect, it } from 'vitest'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import type { Principal } from '../../types/principal'
import { IWMS_LIST_CHAR_CAP } from '../iwmsListCap'
import { executeListMyOrgs } from '../listMyOrgsTool'

function respond(body: unknown, orgId = 9) {
  return (req: IncomingMessage, res: ServerResponse) => {
    ;(req as IncomingMessage & { principal?: Principal }).principal = {
      orgId,
      effectiveOrgSlug: 'acting',
    } as Principal
    res.statusCode = 200
    res.end(JSON.stringify(body))
  }
}

const base = {
  authorization: 'Bearer tok',
  remoteAddress: '203.0.113.8',
  actingOrgId: null,
  effectiveActingOrgId: 9,
}

describe('executeListMyOrgs', () => {
  it('marks the outer default org, not the composed principal org', async () => {
    const outcome = await executeListMyOrgs({
      ...base,
      defaultOrgId: 3,
      input: {},
      handle: respond({
        orgs: [
          {
            orgId: 9,
            orgSlug: 'acting',
            orgName: 'Acting',
            orgType: 2,
            isAdmin: true,
            isProvider: false,
          },
          {
            orgId: 3,
            orgSlug: 'home',
            orgName: 'Home',
            orgType: 2,
            isAdmin: false,
            isProvider: true,
          },
          {
            orgId: 1,
            orgSlug: 'platform',
            orgName: 'Platform',
            orgType: PLATFORM_ORG_TYPE_CODE,
            isAdmin: true,
            isProvider: false,
          },
        ],
      }),
    })
    expect(outcome).toMatchObject({
      kind: 'ok',
      body: {
        orgs: [
          { slug: 'acting', roleLabel: 'Admin', isDefault: false },
          { slug: 'home', roleLabel: 'Provider', isDefault: true },
        ],
      },
    })
  })

  it('does not call the route when the outer default org is missing', async () => {
    let calls = 0
    const outcome = await executeListMyOrgs({
      ...base,
      input: {},
      handle: () => {
        calls += 1
      },
    })
    expect(outcome).toEqual({ kind: 'internal' })
    expect(calls).toBe(0)
  })

  it('keeps the default row when the cap drops the rest', async () => {
    const huge = 'n'.repeat(IWMS_LIST_CHAR_CAP)
    const outcome = await executeListMyOrgs({
      ...base,
      defaultOrgId: 3,
      input: {},
      handle: respond({
        orgs: [
          {
            orgId: 9,
            orgSlug: 'acting',
            orgName: huge,
            orgType: 2,
            isAdmin: false,
            isProvider: false,
          },
          {
            orgId: 3,
            orgSlug: 'home',
            orgName: 'Home',
            orgType: 2,
            isAdmin: true,
            isProvider: false,
          },
        ],
      }),
    })
    expect(outcome).toMatchObject({
      kind: 'ok',
      body: {
        orgs: [{ slug: 'home', isDefault: true }],
        truncated: true,
        hint: 'The organization list was shortened to fit. Name one of these slugs as orgSlug.',
      },
    })
  })
})
