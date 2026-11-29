/**
 * VCP Planner precompute entrypoint (hours + cohort materialization).
 *
 * No arguments is the nightly writer: 13 months, every practice, the build
 * constant. It does not read a trailing-months env var or a definition-version
 * env var. A known argument is a manual run and does not write cohort rows
 * until a receipt exists. `--dry-run` prints the planned counts, records a
 * receipt, and writes no cohort rows.
 *
 * Local:
 *   pnpm --filter @quiver/api precompute:run
 *
 * ECS (nightly):
 *   node dist/jobs/precompute/run.js
 */
import { config as loadDotenv } from 'dotenv'
import 'reflect-metadata'
import { IsNull } from 'typeorm'
import { isPracticeOrgTypeCode } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { getEnvName } from '../../config/env'
import { Org } from '../../entities/Org'
import { PlatformSettingsService } from '../../services/platformSettings/PlatformSettingsService'
import {
  CohortReceiptRequiredError,
  consumeLatestCohortReceipt,
  insertCohortReceipt,
} from '../../services/rpt/cohortRecomputeReceipt'
import {
  parseOrgSelector,
  precomputeAllOrgs,
  type PrecomputeVcpPlannerResult,
} from '../../services/vcp/precomputeVcpPlanner'
import { rehydratePlannerPlans } from '../../services/vcp/vcpPlanRehydrate'
import { reconcileAll } from '../../services/vcp/concessionMappingRevision'
import { runWithJobHeartbeat } from '../../services/jobs/jobHeartbeat'
import { readEcsTaskId } from './ecsTaskId'
import { decidePrecomputeInvocation, type PrecomputeInvocation } from './precomputeInvocation'

if (process.env.NODE_ENV !== 'production') {
  loadDotenv()
}

async function main(): Promise<void> {
  const decision = decidePrecomputeInvocation(process.argv.slice(2))
  if (!decision.ok) {
    console.error(`[precompute] ${decision.reason}`)
    process.exit(1)
  }
  if (decision.mode === 'manual') {
    await runManual(decision)
    return
  }

  await AppDataSource.initialize()
  const dbName = String(AppDataSource.options.database ?? '')
  console.log(
    `[precompute] env=${getEnvName()} db=${dbName} trailingMonths=${decision.trailingMonths} dryRun=false`,
  )

  try {
    await runWithJobHeartbeat(AppDataSource, 'vcp_precompute', async () => {
      const platformSettings = new PlatformSettingsService(AppDataSource)
      const holderId = `precompute-${process.pid}-${Date.now()}`
      const maxConcurrentHeavy = await platformSettings.getWorkQueueMaxConcurrentHeavy()
      const taskId = await readEcsTaskId()
      const result = await precomputeAllOrgs(AppDataSource, {
        trailingMonths: decision.trailingMonths,
        dryRun: false,
        recomputeVisitDates: false,
        backgroundLease: { holder: holderId, maxConcurrentHeavy },
        taskId,
      })
      printResult(result)
      const completedOrgIds = new Set(
        result.results.filter((row) => row.completed).map((row) => row.orgId),
      )
      const rehydrate = await rehydratePlannerPlans(AppDataSource, { completedOrgIds })
      console.log(
        `[precompute] rehydrate rehydrated=${rehydrate.rehydrated} failed=${rehydrate.failed}` +
          ` skipped=${rehydrate.skipped} auditFailed=${rehydrate.auditFailed}`,
      )
      await reconcileAll(AppDataSource)
      const failedCount = rehydrate.failed + rehydrate.auditFailed
      return {
        outcome: failedCount > 0 ? 'partial' : 'ok',
        counts: {
          orgs: result.orgIds.length,
          completedOrgs: completedOrgIds.size,
          rehydrated: rehydrate.rehydrated,
          rehydrateFailed: rehydrate.failed,
        },
        ...(failedCount > 0 ? { errorCode: 'rehydrate_partial' } : {}),
      }
    })
    console.log('[precompute] Done.')
  } finally {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  }
}

async function runManual(
  decision: Extract<PrecomputeInvocation, { ok: true; mode: 'manual' }>,
): Promise<void> {
  if (decision.orgRaw == null) {
    console.error('[precompute] a manual run needs --org')
    process.exit(1)
  }
  await AppDataSource.initialize()
  try {
    const selector = parseOrgSelector(decision.orgRaw)
    const org = await AppDataSource.getRepository(Org).findOne({
      where:
        selector.orgIds != null
          ? { id: selector.orgIds[0], deactivatedAt: IsNull() }
          : { slug: selector.orgSlug, deactivatedAt: IsNull() },
    })
    if (org == null || !isPracticeOrgTypeCode(org.type)) {
      console.error('[precompute] practice not found')
      process.exit(1)
    }
    if (decision.dryRun) {
      const planned = await precomputeAllOrgs(AppDataSource, {
        orgIds: [org.id],
        trailingMonths: decision.trailingMonths,
        dryRun: true,
        recomputeVisitDates: decision.recomputeVisitDates,
      })
      printResult(planned)
      const receipt = await insertCohortReceipt(AppDataSource, {
        channel: 'cli',
        orgId: org.id,
        trailingMonths: decision.trailingMonths,
        requestedByUserId: null,
        actingAsUserId: null,
      })
      console.log(`[precompute] receipt=${receipt.slug}`)
      return
    }
    let receiptSlug: string
    try {
      receiptSlug = await consumeLatestCohortReceipt(AppDataSource, {
        channel: 'cli',
        orgId: org.id,
        trailingMonths: decision.trailingMonths,
        requestedByUserId: null,
      })
    } catch (err) {
      if (err instanceof CohortReceiptRequiredError) {
        console.error(
          '[precompute] a manual run needs an unused receipt for this org, window, and definition version',
        )
        process.exit(1)
      }
      throw err
    }
    const platformSettings = new PlatformSettingsService(AppDataSource)
    const holderId = `precompute-${process.pid}-${Date.now()}`
    const maxConcurrentHeavy = await platformSettings.getWorkQueueMaxConcurrentHeavy()
    const taskId = await readEcsTaskId()
    await precomputeAllOrgs(AppDataSource, {
      orgIds: [org.id],
      trailingMonths: decision.trailingMonths,
      dryRun: false,
      recomputeVisitDates: decision.recomputeVisitDates,
      backgroundLease: { holder: holderId, maxConcurrentHeavy },
      taskId,
      cohortRequest: {
        actorUserId: null,
        actingAsUserId: null,
        systemActor: `vcp-precompute-cli:${getEnvName()}`,
        receiptSlug,
      },
    })
    console.log('[precompute] Done.')
  } finally {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  }
}

function printResult(result: PrecomputeVcpPlannerResult): void {
  console.log(
    `[precompute] window=${result.from.year}-${String(result.from.month).padStart(2, '0')}` +
      `..${result.to.year}-${String(result.to.month).padStart(2, '0')}` +
      ` orgs=${result.orgIds.length} visitAnchorDatesUpdated=${result.visitAnchorDatesUpdated}` +
      `${result.dryRun ? ' (planned)' : ''}`,
  )
  for (const row of result.results) {
    console.log(
      `  - org=${row.orgId} slug=${row.slug}` +
        ` hoursCells=${row.hoursCells} cohortMonths=${row.cohortMonths}` +
        ` snapshotCells=${row.snapshotCells}`,
    )
  }
}

void main().catch((err: unknown) => {
  console.error('[precompute] Failed:', err)
  process.exit(1)
})
