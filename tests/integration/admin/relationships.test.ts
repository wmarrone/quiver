import { expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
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
    const before = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'RELATIONSHIP_CREATED' as never },
    })
    const rel = await client.orgRelationships.create({
      sourceOrgId: net.id,
      targetOrgId: practice.id,
      context: portfolio,
      isHipaaBa: false,
    })
    expect(rel.sourceOrgId).toBe(net.id)
    expect(rel.targetOrgId).toBe(practice.id)
    const afterCreate = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'RELATIONSHIP_CREATED' as never },
    })
    expect(afterCreate - before).toBe(1)

    const listed = await client.orgs.listRelationships(practice.slug)
    expect(listed.some((x) => x.slug === rel.slug)).toBe(true)

    const got = await client.orgRelationships.get(rel.slug)
    expect(got.id).toBe(rel.id)

    const up0 = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'RELATIONSHIP_UPDATED' as never },
    })
    const patched = await client.orgRelationships.patch(rel.slug, { isHipaaBa: true })
    expect(patched.isHipaaBa).toBe(true)
    const up1 = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'RELATIONSHIP_UPDATED' as never },
    })
    expect(up1 - up0).toBe(1)

    const beforeDel = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'RELATIONSHIP_DELETED' as never },
    })
    await client.orgRelationships.remove(rel.slug)
    const afterDel = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'RELATIONSHIP_DELETED' as never },
    })
    expect(afterDel - beforeDel).toBe(1)

    const listedAfter = await client.orgs.listRelationships(practice.slug)
    expect(listedAfter.some((x) => x.slug === rel.slug)).toBe(false)

    const still = await client.orgRelationships.get(rel.slug, { includeDeactivated: true })
    expect(still.deactivatedAt).not.toBeNull()
  })
})
