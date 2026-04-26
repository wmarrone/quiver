import { afterAll, beforeAll, describe as vitestDescribe } from 'vitest'
import { AppDataSource } from '../../apps/api/src/db/data-source'

export const integrationEnabled = process.env.QUIVER_INTEGRATION_DB === '1'

export const describeDb = integrationEnabled ? vitestDescribe : vitestDescribe.skip

beforeAll(async () => {
  if (!integrationEnabled) {
    return
  }
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize()
    await AppDataSource.runMigrations()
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
