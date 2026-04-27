import { expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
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

describeDb('integration: admin locations via ApiClient + audit', () => {
  it('LOCATION_CREATED / LOCATION_UPDATED / LOCATION_DEACTIVATED', async () => {
    const { client } = await createLoggedInPlatformAdminClient(vi.mocked(exchangeAuthorizationCode))
    const audPractice = ORG_TYPE_BY_KEY.get('aud_practice')!.code
    const practice = await client.orgs.create({
      name: `Loc practice ${generateSlug()}`,
      type: audPractice,
      slug: generateSlug(),
    })

    const c0 = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'LOCATION_CREATED' as never },
    })
    const loc = await client.locations.create(
      { name: 'Clinic', type: 'physical', country: 'US' },
      practice.slug,
    )
    expect(loc.orgId).toBe(practice.id)
    const c1 = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'LOCATION_CREATED' as never },
    })
    expect(c1 - c0).toBe(1)

    const u0 = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'LOCATION_UPDATED' as never },
    })
    const patched = await client.locations.update(
      loc.slug,
      { name: 'Clinic Renamed' },
      practice.slug,
    )
    expect(patched.name).toBe('Clinic Renamed')
    const u1 = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'LOCATION_UPDATED' as never },
    })
    expect(u1 - u0).toBe(1)

    const d0 = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'LOCATION_DEACTIVATED' as never },
    })
    await client.locations.remove(loc.slug, practice.slug)
    const d1 = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'LOCATION_DEACTIVATED' as never },
    })
    expect(d1 - d0).toBe(1)
  })
})
