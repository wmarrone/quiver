import { AppDataSource, dataSourceForDatabase } from '../../apps/api/src/db/data-source'
import {
  assertIntegrationDbSafe,
  isIntegrationDbEnabled,
} from '../../apps/api/src/__tests__/support/integrationDbGuard'
import {
  provisionWorkerDatabases,
  readIntegrationWorkerCount,
  workerDatabaseNames,
} from './workerDatabase'

/**
 * Migrate once in the main process before Vitest forks workers.
 * Each worker has its own DataSource; MySQL DDL is not transactional, so
 * parallel runMigrations() against an empty database collide.
 */
export async function setup(): Promise<void> {
  if (!isIntegrationDbEnabled()) {
    return
  }
  if (process.env.QUIVER_INTEGRATION_SHARD === '1') {
    await setupShardDatabases()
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

async function setupShardDatabases(): Promise<void> {
  const prefix = process.env.DB_NAME
  if (prefix == null || prefix.length === 0) {
    throw new Error('DB_NAME prefix is unset')
  }
  const names = workerDatabaseNames(prefix, readIntegrationWorkerCount(process.env))
  assertIntegrationDbSafe()
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize()
  }
  try {
    await provisionWorkerDatabases(names, async (name) => {
      await AppDataSource.query(`CREATE DATABASE \`${name}\``)
      const worker = dataSourceForDatabase(name)
      await worker.initialize()
      try {
        await worker.runMigrations()
        console.log(`migrated ${name}`)
      } finally {
        if (worker.isInitialized) await worker.destroy()
      }
    })
  } finally {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  }
}
