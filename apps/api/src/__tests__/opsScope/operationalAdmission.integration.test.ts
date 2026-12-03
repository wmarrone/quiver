import type { Response } from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { generateSlug, ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import {
  assertCrossOrgWriteAccess,
  assertEffectiveOrgWriteAccess,
} from '../../services/operational/opsScopeWriteTarget'
import { testPrincipal } from '../testPrincipal'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const holding = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code
const stakeholder = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code
const supportServiceContext = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
const networkType = ORG_TYPE_BY_KEY.get('network')!.code
const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const supportType = ORG_TYPE_BY_KEY.get('support_service')!.code
const platformType = ORG_TYPE_BY_KEY.get('platform')!.code

type OrgKind = 'network' | 'support' | 'practice' | 'platform'

/** Seven edges used to sit past the grant walk. The walk has no hop cap. */
const PAST_GRANT_EDGES = 7

async function makeOrg(kind: OrgKind): Promise<Org> {
  const type =
    kind === 'support'
      ? supportType
      : kind === 'practice'
        ? practiceType
        : kind === 'platform'
          ? platformType
          : networkType
  const org = new Org()
  org.name = `${kind}-${generateSlug()}`
  org.type = type
  org.isHipaaCe = kind === 'practice'
  org.isPracticeGroup = false
  org.deactivatedAt = null
  return AppDataSource.getRepository(Org).save(org)
}

async function linkEdge(source: Org, target: Org, context: number): Promise<void> {
  const rel = new OrgRelationship()
  rel.sourceOrgId = source.id
  rel.targetOrgId = target.id
  rel.context = context
  rel.isHipaaBa = false
  rel.deactivatedAt = null
  rel.metadata = null
  await AppDataSource.getRepository(OrgRelationship).save(rel)
}

/** `kinds.length - 1` portfolio edges. The last org is the chain's leaf. */
async function portfolioChain(kinds: OrgKind[]): Promise<Org[]> {
  const orgs: Org[] = []
  for (const kind of kinds) {
    const org = await makeOrg(kind)
    const previous = orgs[orgs.length - 1]
    if (previous != null) {
      await linkEdge(previous, org, portfolio)
    }
    orgs.push(org)
  }
  return orgs
}

function principalFor(
  home: Org,
  effective: Org,
  opts: { isAdmin?: boolean; actingAsUserId?: number | null } = {},
) {
  const isAdmin = opts.isAdmin ?? true
  return testPrincipal({
    userId: 1,
    orgId: home.id,
    orgSlug: home.slug,
    orgType: home.type,
    isAdmin,
    effectiveOrgId: effective.id,
    effectiveOrgSlug: effective.slug,
    effectiveOrgType: effective.type,
    isCrossOrg: effective.id !== home.id,
    actingAsUserId: opts.actingAsUserId ?? null,
    homeOrgType: home.type,
    homeIsAdmin: isAdmin,
  })
}

function mockRes() {
  const res = {
    statusCode: 200,
    body: null as { type?: string } | null,
    status(code: number) {
      this.statusCode = code
      return this
    },
    json(payload: { type?: string; readable?: boolean; slug?: string }) {
      this.body = payload
      return this
    },
    type() {
      return this
    },
  }
  return res as unknown as Response & {
    statusCode: number
    body: { type?: string; readable?: boolean; slug?: string } | null
  }
}

async function expectEffectiveWrite(
  home: Org,
  effective: Org,
  allowed: boolean,
  opts: {
    isAdmin?: boolean
    actingAsUserId?: number | null
    expectReadableSlug?: boolean
  } = {},
) {
  const res = mockRes()
  const ok = await assertEffectiveOrgWriteAccess(
    AppDataSource,
    principalFor(home, effective, opts),
    res,
  )
  expect(ok).toBe(allowed)
  expect(res.statusCode).toBe(allowed ? 200 : 403)
  if (!allowed) {
    expect(res.body?.type).toBe('/problems/cross-org-denied')
    if (opts.expectReadableSlug) {
      expect(res.body?.readable).toBe(true)
      expect(res.body?.slug).toBe(effective.slug)
    }
  }
}

describeOrSkip('operational write admission (set QUIVER_INTEGRATION_DB=1)', () => {
  let openedConnection = false

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize()
      await AppDataSource.runMigrations()
      openedConnection = true
    }
  })

  afterAll(async () => {
    if (openedConnection && AppDataSource.isInitialized) {
      await AppDataSource.destroy()
    }
  })

  it('refuses a practice reached by both a portfolio edge and a stakeholder edge', async () => {
    const home = await makeOrg('network')
    const practice = await makeOrg('practice')
    await linkEdge(home, practice, portfolio)
    await linkEdge(home, practice, stakeholder)
    await expectEffectiveWrite(home, practice, false)
  })

  it('refuses a non-admin seven portfolio edges past the grant, where the tree level is read', async () => {
    const kinds: OrgKind[] = Array.from({ length: PAST_GRANT_EDGES }, () => 'network')
    kinds.push('practice')
    const orgs = await portfolioChain(kinds)
    await expectEffectiveWrite(orgs[0]!, orgs[orgs.length - 1]!, false, {
      isAdmin: false,
      expectReadableSlug: true,
    })
  })

  it('sets stakeholderEntry for a grant-only stakeholder practice and refuses a support-service caller', async () => {
    const home = await makeOrg('network')
    const held = await makeOrg('network')
    const practice = await makeOrg('practice')
    await linkEdge(home, held, holding)
    await linkEdge(held, practice, stakeholder)

    const principal = principalFor(home, home)
    let nexted = false
    await createOrgContextMiddleware(AppDataSource)(
      {
        principal,
        headers: { 'x-org-context': practice.slug },
        audit: null,
      } as never,
      mockRes(),
      () => {
        nexted = true
      },
    )
    expect(nexted).toBe(true)
    expect(principal.stakeholderEntry).toBe(true)
    expect(principal.canAccessPhi).toBe(false)

    const ss = await makeOrg('support')
    const ssPractice = await makeOrg('practice')
    await linkEdge(ss, ssPractice, stakeholder)
    await expectEffectiveWrite(ss, ssPractice, false, { isAdmin: false })
  })

  it('allows an admin seven portfolio edges past the grant, including an owner practice seven edges under the holding', async () => {
    const kinds: OrgKind[] = Array.from({ length: PAST_GRANT_EDGES }, () => 'network')
    kinds.push('practice')
    const deep = await portfolioChain(kinds)
    await expectEffectiveWrite(deep[0]!, deep[deep.length - 1]!, true)

    const ownerKinds: OrgKind[] = Array.from({ length: PAST_GRANT_EDGES + 1 }, () => 'network')
    ownerKinds.push('practice')
    const owned = await portfolioChain(ownerKinds)
    const holdingOrg = owned[1]!
    const practice = owned[owned.length - 1]!
    const res = mockRes()
    const ok = await assertCrossOrgWriteAccess(
      AppDataSource,
      principalFor(owned[0]!, holdingOrg),
      practice.id,
      res,
    )
    expect(ok).toBe(true)
    expect(res.statusCode).toBe(200)
  })

  it('admits a practice seven edges through a support-service org, and admits the same shape inside the grant', async () => {
    const deepKinds: OrgKind[] = ['network', 'support']
    while (deepKinds.length < PAST_GRANT_EDGES) deepKinds.push('network')
    deepKinds.push('practice')
    const deep = await portfolioChain(deepKinds)
    await expectEffectiveWrite(deep[0]!, deep[deep.length - 1]!, true)

    const home = await makeOrg('network')
    const ss = await makeOrg('support')
    const practice = await makeOrg('practice')
    await linkEdge(home, ss, supportServiceContext)
    await linkEdge(ss, practice, supportServiceContext)
    await expectEffectiveWrite(home, practice, true)
    await expectEffectiveWrite(home, practice, false, { isAdmin: false })
    await expectEffectiveWrite(ss, practice, true, { isAdmin: false })
  })

  it('allows a non-impersonating operator whose platform home sources the stakeholder edge, and refuses impersonation', async () => {
    const platform = await makeOrg('platform')
    const practice = await makeOrg('practice')
    await linkEdge(platform, practice, stakeholder)
    await expectEffectiveWrite(platform, practice, true)
    await expectEffectiveWrite(platform, practice, false, { actingAsUserId: 99 })
  })

  it('refuses a deactivated effective org that is not the home org', async () => {
    const home = await makeOrg('network')
    const practice = await makeOrg('practice')
    await linkEdge(home, practice, portfolio)
    practice.deactivatedAt = new Date('2024-01-01T00:00:00.000Z')
    await AppDataSource.getRepository(Org).save(practice)
    await expectEffectiveWrite(home, practice, false)
  })
})
