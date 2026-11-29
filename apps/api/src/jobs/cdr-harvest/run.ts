/**
 * Scheduled incremental CDR harvest entrypoint (Suno Bring current for opted-in orgs).
 *
 * Local:
 *   pnpm --filter @quiver/api cdr-harvest:run
 *   pnpm --filter @quiver/api cdr-harvest:run -- --org <slug|id> --dry-run
 *
 * ECS (EventBridge Scheduler):
 *   node dist/jobs/cdr-harvest/run.js
 */
import 'dotenv/config'
import 'reflect-metadata'
import { KMSClient } from '@aws-sdk/client-kms'
import { AppDataSource } from '../../db/data-source'
import { getAppFieldsKmsKeyArn, getAwsRegion, getEnvName } from '../../config/env'
import { EncryptedFieldService } from '../../services/crypto/EncryptedFieldService'
import { PlatformSettingsService } from '../../services/platformSettings/PlatformSettingsService'
import {
  interruptInFlightIngests,
  stopAcceptingNewIngest,
} from '../../services/cdr/ingestRunRegistry'
import { releaseAllLeasesForHolder } from '../../services/cdr/orgIngestLease'
import { runScheduledHarvestTick } from '../../services/cdr/scheduledHarvestJob'
import { runWithJobHeartbeat } from '../../services/jobs/jobHeartbeat'
import { Org } from '../../entities/Org'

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
  orgRaw: string | undefined
} {
  const envOrg = process.env.CDR_HARVEST_ORG
  const envDry =
    process.env.CDR_HARVEST_DRY_RUN != null &&
    process.env.CDR_HARVEST_DRY_RUN.length > 0 &&
    process.env.CDR_HARVEST_DRY_RUN.toLowerCase() !== 'false' &&
    process.env.CDR_HARVEST_DRY_RUN !== '0'
  return {
    dryRun: argv.includes('--dry-run') || envDry,
    orgRaw:
      readFlagValue(argv, '--org') ?? (envOrg != null && envOrg.length > 0 ? envOrg : undefined),
  }
}

async function resolveOrgFilter(
  orgRaw: string | undefined,
): Promise<{ orgId?: number; orgSlug?: string }> {
  if (orgRaw == null || orgRaw.length === 0) return {}
  if (/^\d+$/.test(orgRaw)) {
    return { orgId: Number.parseInt(orgRaw, 10) }
  }
  const org = await AppDataSource.getRepository(Org).findOne({ where: { slug: orgRaw } })
  if (org == null) {
    throw new Error(`Org not found: ${orgRaw}`)
  }
  return { orgId: org.id, orgSlug: org.slug }
}

let lockHolder: string | null = null
let shuttingDown = false

async function releaseHeldLeasesAndClose(): Promise<void> {
  if (!AppDataSource.isInitialized) return
  await interruptInFlightIngests(AppDataSource)
  if (lockHolder != null) {
    await releaseAllLeasesForHolder(AppDataSource, lockHolder)
  }
  await AppDataSource.destroy()
}

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`[cdr-harvest] Received ${signal}, interrupting in-flight ingest…`)
  stopAcceptingNewIngest()
  try {
    await releaseHeldLeasesAndClose()
  } catch (err) {
    console.error('[cdr-harvest] Shutdown error', err)
    process.exit(1)
  }
  process.exit(0)
}

async function main(): Promise<void> {
  const { dryRun, orgRaw } = parseArgs(process.argv.slice(2))

  process.on('SIGINT', () => {
    void shutdown('SIGINT')
  })
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM')
  })

  await AppDataSource.initialize()
  const dbName = String(AppDataSource.options.database ?? '')

  const encryptedFields = new EncryptedFieldService({
    kms: new KMSClient({ region: getAwsRegion() }),
    keyArn: getAppFieldsKmsKeyArn(),
    env: getEnvName(),
  })
  const platformSettings = new PlatformSettingsService(AppDataSource)
  const orgFilter = await resolveOrgFilter(orgRaw)
  const holderId = `cdr-harvest-${process.pid}-${Date.now()}`
  lockHolder = holderId

  console.log(
    `[cdr-harvest] env=${getEnvName()} db=${dbName}` +
      `${orgRaw != null ? ` org=${orgRaw}` : ''} dryRun=${dryRun}`,
  )

  const execHarvest = async () => {
    const result = await runScheduledHarvestTick(
      {
        dataSource: AppDataSource,
        encryptedFields,
        platformSettings,
        holderId,
      },
      { dryRun, ...orgFilter },
    )
    lockHolder = null

    console.log(
      dryRun
        ? `[cdr-harvest] dry-run: ${result.results.length} due org(s); no leases taken, nothing written`
        : `[cdr-harvest] holder=${result.holder ?? 'none'} orgs=${result.results.length}`,
    )
    let failed = 0
    let ok = 0
    let skipped = 0
    for (const row of result.results) {
      if (row.status === 'failed') failed += 1
      else if (row.status === 'skipped') skipped += 1
      else ok += 1
      console.log(
        `  - org=${row.orgSlug} status=${row.status}` +
          `${row.runSlug != null ? ` run=${row.runSlug}` : ''}` +
          `${row.skipReason != null ? ` skip=${row.skipReason}` : ''}` +
          `${row.error != null ? ` error=${row.error}` : ''}`,
      )
    }
    return {
      outcome: (failed > 0 ? 'partial' : 'ok') as 'partial' | 'ok',
      counts: { total: result.results.length, ok, failed, skipped },
      ...(failed > 0 ? { errorCode: 'harvest_org_failed' } : {}),
    }
  }

  if (dryRun) {
    await execHarvest()
  } else {
    await runWithJobHeartbeat(AppDataSource, 'cdr_harvest', execHarvest)
  }

  console.log(`[cdr-harvest] Done${dryRun ? ' (dry-run)' : ''}.`)
  await AppDataSource.destroy()
}

void main().catch((err: unknown) => {
  console.error('[cdr-harvest] Failed:', err)
  if (shuttingDown) {
    process.exit(1)
    return
  }
  shuttingDown = true
  stopAcceptingNewIngest()
  void releaseHeldLeasesAndClose()
    .catch((shutdownErr: unknown) => {
      console.error('[cdr-harvest] Shutdown error', shutdownErr)
    })
    .finally(() => {
      process.exit(1)
    })
})
