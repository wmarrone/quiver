import { AppDataSource } from '../../apps/api/src/db/data-source'
import {
  assertIntegrationDbSafe,
  isIntegrationDbEnabled,
} from '../../apps/api/src/__tests__/support/integrationDbGuard'

/**
 * Migrate once in the main process before Vitest forks workers.
 * Each worker has its own DataSource; MySQL DDL is not transactional, so
 * parallel runMigrations() against an empty database collide.
 */
export async function setup(): Promise<void> {
  if (!isIntegrationDbEnabled()) {
    return
  }
  assertIntegrationDbSafe()
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize()
  }
  try {
    await AppDataSource.runMigrations()
  } finally {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy()
    }
  }
}
