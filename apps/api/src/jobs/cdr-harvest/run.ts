/**
 * Scheduled incremental CDR harvest entrypoint (Suno Bring current for opted-in orgs).
 *
 * Local:
 *   pnpm --filter @quiver/api cdr-harvest:run
 *   pnpm --filter @quiver/api cdr-harvest:run -- --org <slug|id> --dry-run
 *   pnpm --filter @quiver/api cdr-harvest:run -- --visit-window
 *
 * ECS (EventBridge Scheduler):
 *   node dist/jobs/cdr-harvest/run.js
 *   node dist/jobs/cdr-harvest/run.js --visit-window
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
import {
  createVisitWindowLeaseHolder,
  releaseAllLeasesForHolder,
} from '../../services/cdr/orgIngestLease'
import { releaseAllIntakeVisitDayLeasesForHolder } from '../../services/cdr/intake/intakeVisitDayLease'
import { runScheduledHarvestTick } from '../../services/cdr/scheduledHarvestJob'
import { VISIT_WINDOW_LOG_PREFIX } from '../../services/cdr/visitWindow/constants'
import { releaseVisitWindowTickLease } from '../../services/cdr/visitWindow/tickLease'
import {
  buildVisitWindowHeartbeatReturn,
  runVisitWindowRefreshTick,
} from '../../services/cdr/visitWindow/visitWindowRefreshJob'
import { runWithJobHeartbeat } from '../../services/jobs/jobHeartbeat'
import { Org } from '../../entities/Org'
import { parseCdrHarvestArgs } from './parseArgs'
import {
  createVisitWindowHardExitHandler,
  HARVEST_SHUTDOWN_ERROR_LOG_LINE,
  runBestEffortLeaseRelease,
} from './watchdogExit'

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
let visitWindowTickHolder: string | null = null
let visitWindowAbort: AbortController | null = null
let shuttingDown = false

async function releaseHeldLeasesAndClose(): Promise<void> {
  if (!AppDataSource.isInitialized) return
  visitWindowAbort?.abort()
  const releaseTasks: Array<() => Promise<unknown>> = [
    () => interruptInFlightIngests(AppDataSource),
  ]
  if (lockHolder != null) {
    const holder = lockHolder
    releaseTasks.push(() => releaseAllLeasesForHolder(AppDataSource, holder))
    releaseTasks.push(() => releaseAllIntakeVisitDayLeasesForHolder(AppDataSource, holder))
  }
  if (visitWindowTickHolder != null) {
    const tickHolder = visitWindowTickHolder
    releaseTasks.push(() => releaseVisitWindowTickLease(AppDataSource, tickHolder))
  }
  await runBestEffortLeaseRelease(releaseTasks, () => AppDataSource.destroy())
}

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`[cdr-harvest] Received ${signal}, interrupting in-flight ingest…`)
  stopAcceptingNewIngest()
  try {
    await releaseHeldLeasesAndClose()
  } catch (err) {
    console.error(HARVEST_SHUTDOWN_ERROR_LOG_LINE, err)
    process.exit(1)
  }
  process.exit(0)
}

async function runVisitWindowMode(opts: {
  encryptedFields: EncryptedFieldService
  platformSettings: PlatformSettingsService
  orgFilter: { orgId?: number; orgSlug?: string }
  orgRaw: string | undefined
  dbName: string
}): Promise<void> {
  const holderId = createVisitWindowLeaseHolder()
  lockHolder = holderId
  visitWindowTickHolder = holderId
  visitWindowAbort = new AbortController()

  console.log(
    `${VISIT_WINDOW_LOG_PREFIX} env=${getEnvName()} db=${opts.dbName}` +
      `${opts.orgRaw != null ? ` org=${opts.orgRaw}` : ''}`,
  )

  const handleHardExit = createVisitWindowHardExitHandler({
    release: async () => {
      shuttingDown = true
      stopAcceptingNewIngest()
      await releaseHeldLeasesAndClose()
    },
    exit: (code) => {
      process.exit(code)
    },
  })

  const execVisitWindow = async () => {
    const result = await runVisitWindowRefreshTick(
      {
        dataSource: AppDataSource,
        encryptedFields: opts.encryptedFields,
        platformSettings: opts.platformSettings,
        holderId,
        onHardExit: () => {
          void handleHardExit()
        },
      },
      { ...opts.orgFilter, signal: visitWindowAbort?.signal },
    )
    lockHolder = null
    visitWindowTickHolder = null

    console.log(
      `${VISIT_WINDOW_LOG_PREFIX} holder=${result.holder ?? 'none'}` +
        ` enabled=${result.counts.enabled} due=${result.counts.due}` +
        ` run=${result.counts.orgsRun} ok=${result.counts.orgsSucceeded}` +
        ` skipped=${result.counts.orgsSkipped} budgetSkips=${result.counts.timeBudgetSkips}` +
        ` busy=${result.counts.singleFlightBusy}`,
    )

    return buildVisitWindowHeartbeatReturn(result)
  }

  await runWithJobHeartbeat(AppDataSource, 'cdr_visit_window', execVisitWindow)
  console.log(`${VISIT_WINDOW_LOG_PREFIX} Done.`)
}

async function runScheduledMode(opts: {
  encryptedFields: EncryptedFieldService
  platformSettings: PlatformSettingsService
  orgFilter: { orgId?: number; orgSlug?: string }
  orgRaw: string | undefined
  dryRun: boolean
  dbName: string
}): Promise<void> {
  const holderId = `cdr-harvest-${process.pid}-${Date.now()}`
  lockHolder = holderId

  console.log(
    `[cdr-harvest] env=${getEnvName()} db=${opts.dbName}` +
      `${opts.orgRaw != null ? ` org=${opts.orgRaw}` : ''} dryRun=${opts.dryRun}`,
  )

  const execHarvest = async () => {
    const result = await runScheduledHarvestTick(
      {
        dataSource: AppDataSource,
        encryptedFields: opts.encryptedFields,
        platformSettings: opts.platformSettings,
        holderId,
      },
      { dryRun: opts.dryRun, ...opts.orgFilter },
    )
    lockHolder = null

    console.log(
      opts.dryRun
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

  if (opts.dryRun) {
    await execHarvest()
  } else {
    await runWithJobHeartbeat(AppDataSource, 'cdr_harvest', execHarvest)
  }
  console.log(`[cdr-harvest] Done${opts.dryRun ? ' (dry-run)' : ''}.`)
}

async function main(): Promise<void> {
  const { dryRun, orgRaw, visitWindow } = parseCdrHarvestArgs(process.argv.slice(2))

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

  if (visitWindow) {
    await runVisitWindowMode({ encryptedFields, platformSettings, orgFilter, orgRaw, dbName })
  } else {
    await runScheduledMode({ encryptedFields, platformSettings, orgFilter, orgRaw, dryRun, dbName })
  }

  await AppDataSource.destroy()
}

void main().catch((err: unknown) => {
  console.error('[cdr-harvest] Failed:', err)
  if (shuttingDown) {
    process.exit(1)
    return
  }
  shuttingDown = true
  void releaseHeldLeasesAndClose()
    .catch((shutdownErr: unknown) => {
      console.error(HARVEST_SHUTDOWN_ERROR_LOG_LINE, shutdownErr)
    })
    .finally(() => {
      process.exit(1)
    })
})
