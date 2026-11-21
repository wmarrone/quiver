/**
 * Standalone migration runner for ECS one-off tasks and local `pnpm migrate:run:dist`.
 * Uses the same TypeORM data source and migration list as the API process.
 */
import 'dotenv/config'
import 'reflect-metadata'
import {
  CONSENT_PURGE_DB_USER,
  consentDeployAccountBlockReason,
} from '../services/consent/consentPurgeUser'
import { AppDataSource } from './data-source'

async function assertConsentAccountsAbsent(): Promise<void> {
  const rows: unknown = await AppDataSource.query(
    "SELECT `User` AS user_name FROM mysql.user WHERE `User` = ? OR `User` = ''",
    [CONSENT_PURGE_DB_USER],
  )
  const names = Array.isArray(rows)
    ? rows.map((row) => {
        if (row != null && typeof row === 'object' && 'user_name' in row) {
          const name = row.user_name
          return typeof name === 'string' ? name : ''
        }
        return ''
      })
    : []
  const reason = consentDeployAccountBlockReason(names)
  if (reason != null) throw new Error(reason)
}

async function main(): Promise<void> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize()
  }
  await assertConsentAccountsAbsent()
  const executed = await AppDataSource.runMigrations({ transaction: 'each' })
  if (executed.length === 0) {
    console.log('[migrate] No pending migrations')
  } else {
    for (const m of executed) {
      console.log(`[migrate] Applied: ${m.name}`)
    }
  }
  await AppDataSource.destroy()
}

void main().catch((err: unknown) => {
  console.error('[migrate] Failed:', err)
  process.exit(1)
})
