import { expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { expectOneAudit } from '../helpers/expectOneAudit'
import { createLoggedInPlatformAdminClient } from '../helpers/platformAdminClient'
import { describeDb } from '../setup'

const { exchangeAuthorizationCode } = vi.hoisted(() => ({
  exchangeAuthorizationCode: vi.fn(),
}))

vi.mock('../../../apps/api/src/services/auth/tokenExchange', async (importOriginal) => {
  /* eslint-disable @typescript-eslint/consistent-type-imports -- vitest importOriginal typing */
  const actual =
    await importOriginal<typeof import('../../../apps/api/src/services/auth/tokenExchange')>()
  /* eslint-enable @typescript-eslint/consistent-type-imports */
  return {
    ...actual,
    exchangeAuthorizationCode,
  }
})

describeDb('integration: org relationships via ApiClient + audit', () => {
  it('creates and deletes a relationship with RELATIONSHIP_* audit', async () => {
    const { client } = await createLoggedInPlatformAdminClient(vi.mocked(exchangeAuthorizationCode))
    const audPractice = ORG_TYPE_BY_KEY.get('aud_practice')!.code
    const network = ORG_TYPE_BY_KEY.get('network')!.code
    const net = await client.orgs.create({
      name: `Rel Net ${generateSlug()}`,
      type: network,
      slug: generateSlug(),
    })
    const practice = await client.orgs.create({
      name: `Rel Pr ${generateSlug()}`,
      type: audPractice,
      slug: generateSlug(),
    })

    const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
    const rel = await client.orgRelationships.create({
      sourceOrgSlug: net.slug,
      targetOrgSlug: practice.slug,
      context: portfolio,
      isHipaaBa: false,
    })
    expect(rel.sourceOrgId).toBe(net.id)
    expect(rel.targetOrgId).toBe(practice.id)
    expect(rel.sourceOrgSlug).toBe(net.slug)
    expect(rel.targetOrgSlug).toBe(practice.slug)
    await expectOneAudit('RELATIONSHIP_CREATED', 'org_relationship', rel.id)

    const listed = await client.orgs.listRelationships(practice.slug)
    expect(listed.some((x) => x.slug === rel.slug)).toBe(true)

    const got = await client.orgRelationships.get(rel.slug)
    expect(got.id).toBe(rel.id)

    const patched = await client.orgRelationships.patch(rel.slug, { isHipaaBa: true })
    expect(patched.isHipaaBa).toBe(true)
    await expectOneAudit('RELATIONSHIP_UPDATED', 'org_relationship', rel.id)

    await client.orgRelationships.remove(rel.slug)
    await expectOneAudit('RELATIONSHIP_DELETED', 'org_relationship', rel.id)

    const listedAfter = await client.orgs.listRelationships(practice.slug)
    expect(listedAfter.some((x) => x.slug === rel.slug)).toBe(false)

    const still = await client.orgRelationships.get(rel.slug, { includeDeactivated: true })
    expect(still.deactivatedAt).not.toBeNull()
  })
})
