/**
 * Daily marketing guest retention purge.
 *
 * Deletes download-history rows and code attempts whose invite is more than
 * 90 × 24 hours past expiry or revoke. The invite grant stays.
 *
 * Local:
 *   pnpm --filter @quiver/api marketing-grant-purge:run
 *
 * ECS:
 *   node dist/jobs/marketing-grant-purge/run.js
 */
import { config as loadDotenv } from 'dotenv'
import 'reflect-metadata'
import { AppDataSource } from '../../db/data-source'
import {
  formatMarketingGrantPurgeCounts,
  purgeMarketingGuestRetention,
} from '../../services/marketing/marketingGuestRetention'
import { runWithJobHeartbeat } from '../../services/jobs/jobHeartbeat'

if (process.env.NODE_ENV !== 'production') {
  loadDotenv()
}

async function main(): Promise<void> {
  await AppDataSource.initialize()
  try {
    await runWithJobHeartbeat(AppDataSource, 'marketing_grant_purge', async () => {
      const counts = await purgeMarketingGuestRetention(AppDataSource, new Date())
      console.log(formatMarketingGrantPurgeCounts(counts))
      return {
        outcome: 'ok',
        counts: { ...counts },
      }
    })
  } finally {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  }
}

void main().catch((err: unknown) => {
  console.error('[marketing-grant-purge] Failed:', err)
  process.exit(1)
})
