import { afterAll, beforeAll, describe as vitestDescribe } from 'vitest'
import { AppDataSource } from '../../apps/api/src/db/data-source'
import {
  assertIntegrationDbSafe,
  assertIntegrationEnabledInCi,
} from '../../apps/api/src/__tests__/support/integrationDbGuard'

assertIntegrationEnabledInCi()

export const integrationEnabled = process.env.QUIVER_INTEGRATION_DB === '1'

export const describeDb = integrationEnabled ? vitestDescribe : vitestDescribe.skip

beforeAll(async () => {
  if (!integrationEnabled) {
    return
  }
  assertIntegrationDbSafe()
  // Schema is migrated once in globalSetup. Parallel runMigrations() on an empty database collide.
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize()
  }
})

afterAll(async () => {
  if (!integrationEnabled) {
    return
  }
  if (AppDataSource.isInitialized) {
    await AppDataSource.destroy()
  }
})
