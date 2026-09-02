import { expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { Org } from '../../../apps/api/src/entities/Org'
import { createLoggedInPlatformAdminClient } from '../helpers/platformAdminClient'
import { seedAuthDomain } from '../seed'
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

describeDb('integration: admin users via ApiClient + audit (X-Org-Context)', () => {
  it('USER_CREATED / USER_UPDATED / USER_DEACTIVATED', async () => {
    const { client } = await createLoggedInPlatformAdminClient(vi.mocked(exchangeAuthorizationCode))
    const audPractice = ORG_TYPE_BY_KEY.get('aud_practice')!.code
    const practice = await client.orgs.create({
      name: `Users practice ${generateSlug()}`,
      type: audPractice,
      slug: generateSlug(),
    })
    const domain = `${generateSlug()}.users-int.test`
    const practiceRow = await AppDataSource.getRepository(Org).findOneByOrFail({
      slug: practice.slug,
    })
    await seedAuthDomain(AppDataSource, {
      orgId: practiceRow.id,
      domain,
      providerType: 'cognito_native',
      syncStatus: 'active',
    })
    const loc = await client.locations.create(
      { name: 'HQ', type: 'physical', country: 'US' },
      practice.slug,
    )

    const email = `member-${generateSlug()}@${domain}`
    const c0 = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'USER_CREATED' as never },
    })
    const user = await client.users.create(
      { email, isAdmin: false, locationIds: [loc.id] },
      practice.slug,
    )
    expect(user.email).toBe(email)
    const c1 = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'USER_CREATED' as never },
    })
    expect(c1 - c0).toBe(1)

    const u0 = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'USER_UPDATED' as never },
    })
    const updated = await client.users.update(
      user.slug,
      { isAdmin: true, locationIds: [loc.id] },
      practice.slug,
    )
    expect(updated.isAdmin).toBe(true)
    const u1 = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'USER_UPDATED' as never },
    })
    expect(u1 - u0).toBe(1)

    const d0 = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'USER_DEACTIVATED' as never },
    })
    await client.users.remove(user.slug, practice.slug)
    const d1 = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'USER_DEACTIVATED' as never },
    })
    expect(d1 - d0).toBe(1)
  })
})
