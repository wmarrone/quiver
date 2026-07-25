/**
 * VCP Planner precompute entrypoint (hours + cohort materialization).
 *
 * Local:
 *   pnpm --filter @quiver/api precompute:run
 *   pnpm --filter @quiver/api precompute:run -- --org <slug|id> --trailing-months 13 --dry-run
 *
 * ECS (nightly / one-off):
 *   node dist/jobs/precompute/run.js
 */
import 'dotenv/config'
import 'reflect-metadata'
import { AppDataSource } from '../../db/data-source'
import { getEnvName, getVcpPlannerPrecomputeTrailingMonths } from '../../config/env'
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
} {
  const dryRun = argv.includes('--dry-run')
  const trailingRaw = readFlagValue(argv, '--trailing-months')
  const trailingParsed =
    trailingRaw != null && trailingRaw.length > 0 ? Number.parseInt(trailingRaw, 10) : NaN
  const trailingMonths =
    Number.isFinite(trailingParsed) && trailingParsed > 0
      ? trailingParsed
      : getVcpPlannerPrecomputeTrailingMonths()
  const orgRaw = readFlagValue(argv, '--org')
  return { dryRun, trailingMonths, orgRaw }
}

async function main(): Promise<void> {
  const { dryRun, trailingMonths, orgRaw } = parseArgs(process.argv.slice(2))
  const orgFilter = orgRaw != null ? parseOrgSelector(orgRaw) : {}

  await AppDataSource.initialize()
  const dbName = String(AppDataSource.options.database ?? '')

  console.log(
    `[precompute] env=${getEnvName()} db=${dbName} trailingMonths=${trailingMonths}` +
      `${orgRaw != null ? ` org=${orgRaw}` : ''} dryRun=${dryRun}`,
  )

  const result = await precomputeAllOrgs(AppDataSource, {
    trailingMonths,
    dryRun,
    ...orgFilter,
  })

  console.log(
    `[precompute] window=${result.from.year}-${String(result.from.month).padStart(2, '0')}` +
      `..${result.to.year}-${String(result.to.month).padStart(2, '0')}` +
      ` orgs=${result.orgIds.length}`,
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
