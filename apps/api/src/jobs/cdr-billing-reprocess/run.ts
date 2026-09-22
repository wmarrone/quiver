/**
 * Pre-launch billing purge + inbound-file reset.
 *
 * Local:
 *   pnpm --filter @quiver/api cdr-billing-reprocess:run -- --org <slug|id>
 *   pnpm --filter @quiver/api cdr-billing-reprocess:run -- --org <slug|id> --dry-run
 *
 * ECS:
 *   node dist/jobs/cdr-billing-reprocess/run.js --org <slug|id>
 */
import 'dotenv/config'
import 'reflect-metadata'
import { AppDataSource } from '../../db/data-source'
import { getEnvName } from '../../config/env'
import { runCdrBillingReprocess } from '../../services/cdr/billingReprocess'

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

function parseArgs(argv: readonly string[]): { dryRun: boolean; orgRaw: string } {
  const dryRun =
    argv.includes('--dry-run') || process.env.CDR_BILLING_REPROCESS_DRY_RUN === 'true'
  const orgRaw = readFlagValue(argv, '--org') ?? process.env.CDR_BILLING_REPROCESS_ORG
  if (orgRaw == null || orgRaw.trim().length === 0) {
    throw new Error('cdr-billing-reprocess: --org is required')
  }
  return { dryRun, orgRaw: orgRaw.trim() }
}

async function main(): Promise<void> {
  const { dryRun, orgRaw } = parseArgs(process.argv.slice(2))

  await AppDataSource.initialize()
  const dbName = String(AppDataSource.options.database ?? '')

  console.log(
    `[cdr-billing-reprocess] env=${getEnvName()} db=${dbName} org=${orgRaw} dryRun=${dryRun}`,
  )

  const result = await runCdrBillingReprocess(AppDataSource, { orgRaw, dryRun })
  console.log(
    `[cdr-billing-reprocess] org=${result.orgId} slug=${result.slug}` +
      ` practice=${result.sunoPracticeId}` +
      ` payments=${result.counts.payments} adjustments=${result.counts.adjustments}` +
      ` lineItems=${result.counts.lineItems} invoices=${result.counts.invoices}` +
      ` captures=${result.counts.captures} inboundFiles=${result.counts.inboundFiles}` +
      `${dryRun ? ' (planned)' : ''}`,
  )
  console.log(`[cdr-billing-reprocess] Done${dryRun ? ' (dry-run)' : ''}.`)
  await AppDataSource.destroy()
}

void main().catch((err: unknown) => {
  console.error('[cdr-billing-reprocess] Failed:', err)
  process.exit(1)
})
