import { afterAll, beforeAll, beforeEach, describe as vitestDescribe } from 'vitest'
import { AppDataSource } from '../../apps/api/src/db/data-source'
import { RateLimitHit } from '../../apps/api/src/entities/RateLimitHit'
import { assertIntegrationDbSafe } from '../../apps/api/src/__tests__/support/integrationDbGuard'

export const integrationEnabled = process.env['QUIVER_INTEGRATION_DB'] === '1'

process.env.SESSION_COOKIE_SECURE = 'false'
delete process.env.SESSION_COOKIE_DOMAIN

export const describeDb = integrationEnabled ? vitestDescribe : vitestDescribe.skip

beforeAll(async () => {
  if (!integrationEnabled) {
    return
  }
  assertIntegrationDbSafe()
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize()
    await AppDataSource.runMigrations()
  }
})

beforeEach(async () => {
  if (!integrationEnabled || !AppDataSource.isInitialized) {
    return
  }
  /** Shared IP initiate limiter is 5/60s; files in this glob exceed that together (R10.7). */
  await AppDataSource.createQueryBuilder().delete().from(RateLimitHit).execute()
})

afterAll(async () => {
  if (!integrationEnabled) {
    return
  }
  if (AppDataSource.isInitialized) {
    await AppDataSource.destroy()
  }
})
