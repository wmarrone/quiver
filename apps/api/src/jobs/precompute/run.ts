/**
 * VCP Planner precompute entrypoint (hours + cohort materialization).
 *
 * Local:
 *   pnpm --filter @quiver/api precompute:run
 *   pnpm --filter @quiver/api precompute:run -- --org <slug|id> --trailing-months 13 --dry-run
 *   pnpm --filter @quiver/api precompute:run -- --recompute-visit-dates
 *
 * ECS (nightly / one-off):
 *   node dist/jobs/precompute/run.js
 */
import 'dotenv/config'
import 'reflect-metadata'
import { AppDataSource } from '../../db/data-source'
import { getEnvName, getVcpPlannerPrecomputeTrailingMonths } from '../../config/env'
import { PlatformSettingsService } from '../../services/platformSettings/PlatformSettingsService'
import { parseOrgSelector, precomputeAllOrgs } from '../../services/vcp/precomputeVcpPlanner'

function readFlagValue(argv: readonly string[], name: string): string | undefined {
  const eqPrefix = `${name}=`
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === name) {
      return argv[i + 1]
    }
    if (arg.startsWith(eqPrefix)) {
      return arg.slice(eqPrefix.length)
    }
  }
  return undefined
}

function parseArgs(argv: readonly string[]): {
  dryRun: boolean
  trailingMonths: number
  orgRaw: string | undefined
  recomputeVisitDates: boolean
} {
  const dryRun = argv.includes('--dry-run')
  const recomputeVisitDates = argv.includes('--recompute-visit-dates')
  const trailingRaw = readFlagValue(argv, '--trailing-months')
  const trailingParsed =
    trailingRaw != null && trailingRaw.length > 0 ? Number.parseInt(trailingRaw, 10) : NaN
  const trailingMonths =
    Number.isFinite(trailingParsed) && trailingParsed > 0
      ? trailingParsed
      : getVcpPlannerPrecomputeTrailingMonths()
  const orgRaw = readFlagValue(argv, '--org')
  return { dryRun, trailingMonths, orgRaw, recomputeVisitDates }
}

async function main(): Promise<void> {
  const { dryRun, trailingMonths, orgRaw, recomputeVisitDates } = parseArgs(process.argv.slice(2))
  const orgFilter = orgRaw != null ? parseOrgSelector(orgRaw) : {}

  await AppDataSource.initialize()
  const dbName = String(AppDataSource.options.database ?? '')

  console.log(
    `[precompute] env=${getEnvName()} db=${dbName} trailingMonths=${trailingMonths}` +
      `${orgRaw != null ? ` org=${orgRaw}` : ''} dryRun=${dryRun}` +
      ` recomputeVisitDates=${recomputeVisitDates}`,
  )

  const platformSettings = new PlatformSettingsService(AppDataSource)
  const holderId = `precompute-${process.pid}-${Date.now()}`
  const maxConcurrentHeavy = dryRun ? 1 : await platformSettings.getWorkQueueMaxConcurrentHeavy()
  const result = await precomputeAllOrgs(AppDataSource, {
    trailingMonths,
    dryRun,
    recomputeVisitDates,
    ...orgFilter,
    ...(dryRun ? {} : { backgroundLease: { holder: holderId, maxConcurrentHeavy } }),
  })

  console.log(
    `[precompute] window=${result.from.year}-${String(result.from.month).padStart(2, '0')}` +
      `..${result.to.year}-${String(result.to.month).padStart(2, '0')}` +
      ` orgs=${result.orgIds.length} visitAnchorDatesUpdated=${result.visitAnchorDatesUpdated}`,
  )

  for (const row of result.results) {
    console.log(
      `  - org=${row.orgId} slug=${row.slug}` +
        ` hoursCells=${row.hoursCells} cohortMonths=${row.cohortMonths}` +
        ` snapshotCells=${row.snapshotCells}` +
        `${dryRun ? ' (planned)' : ''}`,
    )
  }

  console.log(`[precompute] Done${dryRun ? ' (dry-run)' : ''}.`)
  await AppDataSource.destroy()
}

void main().catch((err: unknown) => {
  console.error('[precompute] Failed:', err)
  process.exit(1)
})
