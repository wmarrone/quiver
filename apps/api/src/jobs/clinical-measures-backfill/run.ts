/**
 * One-off clinical measures backfill. This is not the CDR harvest job.
 *
 *   node dist/jobs/clinical-measures-backfill/run.js --org <org-slug>
 *
 * Environment overrides, never secret values:
 *   CLINICAL_MEASURES_BACKFILL_DRY_RUN=true
 *     Unset or empty is a dry run. Set false or 0 for a writing run.
 *   CLINICAL_MEASURES_BACKFILL_OPERATOR=<user.slug>
 *   QUIVER_COMMIT_SHA=<commit>
 *   CLINICAL_MEASURES_BACKFILL_MARK_GO_URL=<url>  (writing run in prod)
 *
 * The task role is the harvest role. Database secrets come from the task
 * definition. This process does not log process.env or a bearer token.
 */
import 'dotenv/config'
import 'reflect-metadata'
import { IsNull } from 'typeorm'
import { KMSClient } from '@aws-sdk/client-kms'
import { AppDataSource } from '../../db/data-source'
import { getAppFieldsKmsKeyArn, getAwsRegion, getEnvName } from '../../config/env'
import { User } from '../../entities/User'
import { Org } from '../../entities/Org'
import { EncryptedFieldService } from '../../services/crypto/EncryptedFieldService'
import { PlatformSettingsService } from '../../services/platformSettings/PlatformSettingsService'
import { CdrHarvestService } from '../../services/cdr/CdrHarvestService'
import { parseClinicalMeasuresBackfillArgs, requireActiveOperator } from './args'

async function main(): Promise<void> {
  const args = parseClinicalMeasuresBackfillArgs(process.argv.slice(2), process.env)
  await AppDataSource.initialize()
  try {
    const operator = await requireActiveOperator(async (slug) => {
      const user = await AppDataSource.getRepository(User).findOne({
        where: { slug, deactivatedAt: IsNull() },
      })
      if (user == null) return null
      const home = await AppDataSource.getRepository(Org).findOne({ where: { id: user.orgId } })
      return {
        id: user.id,
        slug: user.slug,
        isAdmin: user.isAdmin,
        cognitoSub: user.cognitoSub,
        homeOrgType: home?.type ?? -1,
      }
    }, args.operatorSlug)

    const org = await AppDataSource.getRepository(Org).findOne({ where: { slug: args.orgSlug } })
    if (org == null) {
      throw new Error(`Org not found: ${args.orgSlug}`)
    }

    const service = new CdrHarvestService({
      dataSource: AppDataSource,
      encryptedFields: new EncryptedFieldService({
        kms: new KMSClient({ region: getAwsRegion() }),
        keyArn: getAppFieldsKmsKeyArn(),
        env: getEnvName(),
      }),
      platformSettings: new PlatformSettingsService(AppDataSource),
    })

    const { runSlug } = await service.runClinicalMeasuresBackfill(org.id, operator.id, {
      dryRun: args.dryRun,
      operatorSlug: operator.slug,
      commitSha: args.commitSha,
      markGoUrl: args.markGoUrl,
      awaitCompletion: true,
    })
    console.log(
      `[clinical-measures-backfill] org=${args.orgSlug} dryRun=${args.dryRun} run=${runSlug}`,
    )
  } finally {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  }
}

void main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err)
  console.error(`[clinical-measures-backfill] Failed: ${message}`)
  process.exit(1)
})
