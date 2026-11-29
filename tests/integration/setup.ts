import { afterAll, beforeAll, describe as vitestDescribe, vi } from 'vitest'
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
  if (process.env.QUIVER_INTEGRATION_SHARD === '1') {
    const rows = (await AppDataSource.query('SELECT DATABASE() AS db')) as Array<{
      db: string | null
    }>
    const actual = rows[0]?.db ?? ''
    if (actual !== process.env.DB_NAME) {
      throw new Error('connected database does not match the worker database')
    }
  }
})

afterAll(async () => {
  try {
    if (integrationEnabled && AppDataSource.isInitialized) {
      await AppDataSource.destroy()
    }
  } finally {
    // applyIntegrationAuthEnv stubs process.env. Restore after every file
    // so the next file on this worker sees the values it started with.
    vi.unstubAllEnvs()
  }
})
