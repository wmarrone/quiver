/**
 * VCP sample-data generator entrypoint.
 *
 * Edit `config.ts` (flip dryRun to false to persist), then:
 *   pnpm --filter @quiver/api seed:sample-data
 */
import 'dotenv/config'
import 'reflect-metadata'
import { AppDataSource } from '../data-source'
import { getEnvName } from '../../config/env'
import { SAMPLE_DATA_CONFIG } from './config'
import { assertNotProductionDb, assertSampleDataEnvAllowed, logTarget } from './guards'
import { purgeSampleOrgs } from './purgeLib'
import { generateSampleData } from './seed'

async function main(): Promise<void> {
  assertSampleDataEnvAllowed()
  await AppDataSource.initialize()
  const dbName = String(AppDataSource.options.database ?? '')
  assertNotProductionDb(dbName)

  const config = SAMPLE_DATA_CONFIG
  logTarget({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: process.env.DB_PORT ?? '3306',
    dbName,
    envName: getEnvName(),
    dryRun: config.dryRun,
  })

  console.log(
    `[sample-data] seed=${config.seed} portfolios=${config.portfolios.length} ` +
      `standalone=${config.standalonePractices} reset=${config.reset}`,
  )

  if (config.dryRun) {
    const planned =
      config.standalonePractices + config.portfolios.reduce((s, p) => s + p.practices, 0)
    console.log(
      `[sample-data] Would generate ~${Math.min(planned, config.maxPractices)} practices ` +
        `(maxPractices=${config.maxPractices}). Set SAMPLE_DATA_CONFIG.dryRun=false to write.`,
    )
    for (const p of config.portfolios) {
      console.log(`  - portfolio "${p.name}" (${p.type}): ${p.practices} practices`)
    }
    console.log(`  - standalone practices: ${config.standalonePractices}`)
    await AppDataSource.destroy()
    return
  }

  if (config.reset) {
    const qr = AppDataSource.createQueryRunner()
    try {
      await purgeSampleOrgs(qr, config.orgPrefix, { dryRun: false })
    } finally {
      await qr.release()
    }
  }

  const summary = await generateSampleData(AppDataSource, config)

  console.log('\n[sample-data] Done.')
  console.log(`  Portfolios: ${summary.portfolioOrgs.length}`)
  for (const p of summary.portfolioOrgs) {
    console.log(`    - [${p.type}] ${p.name} slug=${p.slug} id=${p.id}`)
  }
  console.log(`  Practices: ${summary.practices.length}`)
  for (const p of summary.practices) {
    console.log(
      `    - ${p.name} (${p.archetype}) locs=${p.locations} providers=${p.providers} ` +
        `patients=${p.patients} users=${p.users.join(', ')}`,
    )
  }
  console.log(
    '\nImpersonate a practice or portfolio user from the platform operator shell to view VCP Planner.',
  )

  await AppDataSource.destroy()
}

void main().catch((err: unknown) => {
  console.error('[sample-data] Failed:', err)
  process.exit(1)
})
