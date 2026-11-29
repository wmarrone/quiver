import type { IncomingMessage, ServerResponse } from 'node:http'
import { describe, expect, it } from 'vitest'
import { ACTIVE_ORG_UNAVAILABLE, PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import type { Principal } from '../../types/principal'
import { IWMS_LIST_CHAR_CAP } from '../iwmsListCap'
import { executeListMyOrgs, LIST_MY_ORGS_DESCRIPTION } from '../listMyOrgsTool'

function respond(body: unknown, status = 200, orgId = 9, homeOrgType = 2) {
  return (req: IncomingMessage, res: ServerResponse) => {
    ;(req as IncomingMessage & { principal?: Principal }).principal = {
      orgId,
      homeOrgType,
      effectiveOrgSlug: 'acting',
    } as Principal
    res.statusCode = status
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
  it('describes memberships as the orgs an agent can act as', () => {
    expect(LIST_MY_ORGS_DESCRIPTION).toContain('organizations you can act as')
    expect(LIST_MY_ORGS_DESCRIPTION).toContain(
      'Organizations reached only through your network are read-only.',
    )
  })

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
          { slug: 'acting', roleLabel: 'Manager', isDefault: false },
          { slug: 'home', roleLabel: 'Provider', isDefault: true },
        ],
      },
    })
  })

  it('includes the Platform org row ONLY when homeOrgType is Platform', async () => {
    const payload = {
      orgs: [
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
    }
    const platformHome = await executeListMyOrgs({
      ...base,
      defaultOrgId: 1,
      input: {},
      handle: respond(payload, 200, 1, PLATFORM_ORG_TYPE_CODE),
    })
    expect(platformHome).toMatchObject({
      kind: 'ok',
      body: {
        orgs: [
          { slug: 'home', roleLabel: 'Provider', isDefault: false },
          { slug: 'platform', roleLabel: 'Admin', isDefault: true },
        ],
      },
    })

    const customerHome = await executeListMyOrgs({
      ...base,
      defaultOrgId: 3,
      input: {},
      handle: respond(payload, 200, 3, 2),
    })
    expect(customerHome).toMatchObject({
      kind: 'ok',
      body: {
        orgs: [{ slug: 'home', roleLabel: 'Provider', isDefault: true }],
      },
    })
  })

  it('QVR-261-AC9: returns web-consistent role labels for practice groups, practices, and regular networks without leaking internal fields', async () => {
    const outcome = await executeListMyOrgs({
      ...base,
      defaultOrgId: 10,
      input: {},
      handle: respond({
        orgs: [
          {
            orgId: 10,
            orgSlug: 'pg-mgr',
            orgName: 'PG Manager',
            orgType: 1,
            isPracticeGroup: true,
            isAdmin: true,
            isProvider: false,
          },
          {
            orgId: 11,
            orgSlug: 'pg-prov',
            orgName: 'PG Provider',
            orgType: 1,
            isPracticeGroup: 1,
            isAdmin: false,
            isProvider: true,
          },
          {
            orgId: 12,
            orgSlug: 'pg-both',
            orgName: 'PG Manager Provider',
            orgType: 1,
            isPracticeGroup: true,
            isAdmin: true,
            isProvider: true,
          },
          {
            orgId: 13,
            orgSlug: 'pg-pcc',
            orgName: 'PG PCC',
            orgType: 1,
            isPracticeGroup: true,
            isAdmin: false,
            isProvider: false,
          },
          {
            orgId: 14,
            orgSlug: 'net-admin',
            orgName: 'Net Admin',
            orgType: 1,
            isPracticeGroup: false,
            isAdmin: true,
            isProvider: false,
          },
          {
            orgId: 15,
            orgSlug: 'net-user',
            orgName: 'Net User',
            orgType: 1,
            isPracticeGroup: false,
            isAdmin: false,
            isProvider: false,
          },
        ],
      }),
    })
    expect(outcome).toMatchObject({
      kind: 'ok',
      body: {
        orgs: [
          { slug: 'pg-mgr', name: 'PG Manager', roleLabel: 'Manager', isDefault: true },
          { slug: 'pg-prov', name: 'PG Provider', roleLabel: 'Provider', isDefault: false },
          {
            slug: 'pg-both',
            name: 'PG Manager Provider',
            roleLabel: 'Manager · Provider',
            isDefault: false,
          },
          { slug: 'pg-pcc', name: 'PG PCC', roleLabel: 'PCC', isDefault: false },
          { slug: 'net-admin', name: 'Net Admin', roleLabel: 'Admin', isDefault: false },
          { slug: 'net-user', name: 'Net User', roleLabel: 'User', isDefault: false },
        ],
      },
    })
    if (outcome.kind === 'ok') {
      const orgs = (outcome.body as { orgs: Array<Record<string, unknown>> }).orgs
      for (const org of orgs) {
        expect(Object.keys(org).sort()).toEqual(['isDefault', 'name', 'roleLabel', 'slug'])
      }
    }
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

  it('reads numeric strings and a member flag of 1', async () => {
    const outcome = await executeListMyOrgs({
      ...base,
      defaultOrgId: 4,
      input: {},
      handle: respond({
        orgs: [
          {
            orgId: '4',
            orgSlug: 'home',
            orgName: 'Home',
            orgType: '2',
            isAdmin: 0,
            isProvider: 1,
          },
        ],
      }),
    })
    expect(outcome).toMatchObject({
      kind: 'ok',
      body: { orgs: [{ slug: 'home', roleLabel: 'Provider', isDefault: true }], truncated: false },
    })
  })

  it('rejects a list that is not org rows', async () => {
    const outcome = await executeListMyOrgs({
      ...base,
      defaultOrgId: 3,
      input: {},
      handle: respond({ orgs: [{ orgId: 'nope' }] }),
    })
    expect(outcome).toEqual({ kind: 'invalid', detail: 'The organization list could not be read.' })
  })

  it('returns unauthorized, denied, failed, and internal from the composed call', async () => {
    const unauthorized = await executeListMyOrgs({
      ...base,
      defaultOrgId: 3,
      input: {},
      handle: respond({}, 401),
    })
    expect(unauthorized).toEqual({ kind: 'unauthorized' })

    const denied = await executeListMyOrgs({
      ...base,
      defaultOrgId: 3,
      input: {},
      handle: respond({ type: '/problems/cross-org-denied', status: 403 }, 403),
    })
    expect(denied).toMatchObject({ kind: 'denied' })

    const unavailable = await executeListMyOrgs({
      ...base,
      defaultOrgId: 3,
      input: {},
      handle: respond({ type: ACTIVE_ORG_UNAVAILABLE, status: 403 }, 403),
    })
    expect(unavailable).toMatchObject({ kind: 'denied', unavailable: true })

    const failed = await executeListMyOrgs({
      ...base,
      defaultOrgId: 3,
      input: {},
      handle: respond({ type: '/problems/internal-error', status: 500 }, 500),
    })
    expect(failed.kind).toBe('failed')

    const noPrincipal = await executeListMyOrgs({
      ...base,
      defaultOrgId: 3,
      input: {},
      handle: (_req, res) => {
        res.statusCode = 200
        res.end('{}')
      },
    })
    expect(noPrincipal).toEqual({ kind: 'internal' })

    const zero = await executeListMyOrgs({
      ...base,
      defaultOrgId: 0,
      input: {},
      handle: respond({ orgs: [] }),
    })
    expect(zero).toEqual({ kind: 'internal' })
  })

  it('drops a default org that alone exceeds the cap', async () => {
    const outcome = await executeListMyOrgs({
      ...base,
      defaultOrgId: 3,
      input: {},
      handle: respond({
        orgs: [
          {
            orgId: 3,
            orgSlug: 'home',
            orgName: 'n'.repeat(IWMS_LIST_CHAR_CAP),
            orgType: 2,
            isAdmin: 1,
            isProvider: 1,
          },
        ],
      }),
    })
    expect(outcome).toMatchObject({
      kind: 'ok',
      body: { orgs: [], truncated: true },
    })
  })
})
