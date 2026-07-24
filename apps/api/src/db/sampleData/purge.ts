/**
 * Purge `[SAMPLE]` (or configured prefix) orgs and everything hanging off them.
 *
 *   pnpm --filter @quiver/api seed:sample-data:purge
 *
 * Honors SAMPLE_DATA_CONFIG.dryRun (true = report only).
 */
import 'dotenv/config'
import 'reflect-metadata'
import { AppDataSource } from '../data-source'
import { getEnvName } from '../../config/env'
import { SAMPLE_DATA_CONFIG } from './config'
import { assertNotProductionDb, assertSampleDataEnvAllowed, logTarget } from './guards'
import { purgeSampleOrgs } from './purgeLib'

async function main(): Promise<void> {
  assertSampleDataEnvAllowed()
  await AppDataSource.initialize()
  const dbName = String(AppDataSource.options.database ?? '')
  assertNotProductionDb(dbName)

  const dryRun = SAMPLE_DATA_CONFIG.dryRun
  logTarget({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: process.env.DB_PORT ?? '3306',
    dbName,
    envName: getEnvName(),
    dryRun,
  })

  const qr = AppDataSource.createQueryRunner()
  try {
    await purgeSampleOrgs(qr, SAMPLE_DATA_CONFIG.orgPrefix, { dryRun })
  } finally {
    await qr.release()
    await AppDataSource.destroy()
  }
}

void main().catch((err: unknown) => {
  console.error('[sample-data:purge] Failed:', err)
  process.exit(1)
})
