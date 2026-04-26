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
    const a = await client.orgs.create({
      name: `Rel A ${generateSlug()}`,
      type: audPractice,
      slug: generateSlug(),
    })
    const b = await client.orgs.create({
      name: `Rel B ${generateSlug()}`,
      type: audPractice,
      slug: generateSlug(),
    })

    const owner = RELATIONSHIP_CONTEXT_BY_KEY.get('owner')!.code
    const before = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'RELATIONSHIP_CREATED' as never },
    })
    const rel = await client.orgRelationships.create({
      sourceOrgId: a.id,
      targetOrgId: b.id,
      context: owner,
      isHipaaBa: false,
    })
    expect(rel.sourceOrgId).toBe(a.id)
    expect(rel.targetOrgId).toBe(b.id)
    const afterCreate = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'RELATIONSHIP_CREATED' as never },
    })
    expect(afterCreate - before).toBe(1)

    const beforeDel = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'RELATIONSHIP_DELETED' as never },
    })
    await client.orgRelationships.remove(rel.id)
    const afterDel = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'RELATIONSHIP_DELETED' as never },
    })
    expect(afterDel - beforeDel).toBe(1)
  })
})
