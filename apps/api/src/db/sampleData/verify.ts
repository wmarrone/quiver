/**
 * Scripted check: call VcpPlannerActualsService for one sample practice and one portfolio.
 *
 *   pnpm --filter @quiver/api seed:sample-data:verify
 */
import 'dotenv/config'
import 'reflect-metadata'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../data-source'
import { getEnvName } from '../../config/env'
import { Org } from '../../entities/Org'
import { createVcpPlannerActualsService } from '../../services/vcp/vcpPlannerActualsService'
import { SAMPLE_DATA_CONFIG } from './config'
import { assertNotProductionDb, assertSampleDataEnvAllowed, logTarget } from './guards'

function assertNonNull(label: string, value: unknown): void {
  if (value == null) {
    throw new Error(`[verify] Expected ${label} to be non-null`)
  }
}

function assertInBand(label: string, value: number | null, min: number, max: number): void {
  assertNonNull(label, value)
  const n = value as number
  if (n < min || n > max) {
    throw new Error(`[verify] ${label}=${n} outside expected band [${min}, ${max}]`)
  }
}

async function getActualsWithRetry(
  service: ReturnType<typeof createVcpPlannerActualsService>,
  orgId: number,
  attempts = 5,
): Promise<Awaited<ReturnType<typeof service.getActuals>>> {
  let lastErr: unknown
  for (let i = 0; i < attempts; i++) {
    try {
      return await service.getActuals(orgId, 'T12')
    } catch (err) {
      lastErr = err
      const msg = err instanceof Error ? err.message : String(err)
      if (!/Deadlock|Duplicate entry/i.test(msg) || i === attempts - 1) {
        throw err
      }
      console.warn(`[verify] Transient DB conflict on attempt ${i + 1}; retrying…`)
      await new Promise((r) => setTimeout(r, 500 * (i + 1)))
    }
  }
  throw lastErr
}

async function main(): Promise<void> {
  assertSampleDataEnvAllowed()
  await AppDataSource.initialize()
  const dbName = String(AppDataSource.options.database ?? '')
  assertNotProductionDb(dbName)
  logTarget({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: process.env.DB_PORT ?? '3306',
    dbName,
    envName: getEnvName(),
    dryRun: false,
  })

  const prefix = SAMPLE_DATA_CONFIG.orgPrefix
  const orgRepo = AppDataSource.getRepository(Org)

  const practices = await orgRepo
    .createQueryBuilder('o')
    .where('o.name LIKE :prefix', { prefix: `${prefix}%` })
    .andWhere('o.type = :type', { type: ORG_TYPE_BY_KEY.get('aud_practice')!.code })
    .andWhere('o.deactivated_at IS NULL')
    .orderBy('o.id', 'ASC')
    .getMany()

  const networks = await orgRepo
    .createQueryBuilder('o')
    .where('o.name LIKE :prefix', { prefix: `${prefix}%` })
    .andWhere('o.type = :type', { type: ORG_TYPE_BY_KEY.get('network')!.code })
    .andWhere('o.deactivated_at IS NULL')
    .orderBy('o.id', 'ASC')
    .getMany()

  if (practices.length === 0) {
    throw new Error(
      `[verify] No sample practices found (prefix "${prefix}"). Run seed:sample-data with dryRun=false first.`,
    )
  }

  const service = createVcpPlannerActualsService(AppDataSource)
  const practiceOrg = practices[0]!
  console.log(`[verify] Practice actuals for ${practiceOrg.name} (id=${practiceOrg.id})…`)
  const practiceActuals = await getActualsWithRetry(service, practiceOrg.id)

  assertNonNull('revenueActual', practiceActuals.revenueActual)
  assertNonNull('totalUnitCountActual', practiceActuals.totalUnitCountActual)
  assertNonNull(
    'privateAverageTransactionPriceActual',
    practiceActuals.privateAverageTransactionPriceActual,
  )
  assertNonNull('hoursAvailableActual', practiceActuals.hoursAvailableActual)
  assertNonNull('activeDatabaseCountActual', practiceActuals.activeDatabaseCountActual)
  assertInBand(
    'privateAverageTransactionPriceActual',
    practiceActuals.privateAverageTransactionPriceActual,
    2000,
    12000,
  )
  if (practiceActuals.utilizationActual != null) {
    assertInBand('utilizationActual', practiceActuals.utilizationActual, 20, 120)
  }
  if (practiceActuals.closeRateActual == null || practiceActuals.closeRateActual <= 0) {
    throw new Error(
      `[verify] closeRateActual=${practiceActuals.closeRateActual}; expected > 0 (T12 new-patient closes)`,
    )
  }

  console.log(
    `  revenue=$${practiceActuals.revenueActual} units=${practiceActuals.totalUnitCountActual} ` +
      `privateATP=$${practiceActuals.privateAverageTransactionPriceActual} ` +
      `hours=${practiceActuals.hoursAvailableActual} util=${practiceActuals.utilizationActual}% ` +
      `activeDB=${practiceActuals.activeDatabaseCountActual} ` +
      `closeRate=${practiceActuals.closeRateActual}`,
  )

  if (networks.length > 0) {
    const network = networks[0]!
    console.log(`[verify] Portfolio actuals for ${network.name} (id=${network.id})…`)
    const rollup = await getActualsWithRetry(service, network.id)
    if (rollup.practiceOrgCount < 1) {
      throw new Error(
        `[verify] Network rollup returned practiceOrgCount=${rollup.practiceOrgCount}; expected >= 1`,
      )
    }
    assertNonNull('rollup.revenueActual', rollup.revenueActual)
    console.log(
      `  practiceOrgCount=${rollup.practiceOrgCount} revenue=$${rollup.revenueActual} ` +
        `slugs=${rollup.practiceOrgSlugs.join(',')}`,
    )
  } else {
    console.log('[verify] No network portfolio found — skipped rollup check.')
  }

  console.log('[verify] OK')
  await AppDataSource.destroy()
}

void main().catch((err: unknown) => {
  console.error('[verify] Failed:', err)
  process.exit(1)
})
