/**
 * Standalone migration runner for ECS one-off tasks and local `pnpm migrate:run:dist`.
 * Uses the same TypeORM data source and migration list as the API process.
 */
import 'dotenv/config'
import 'reflect-metadata'
import { AppDataSource } from './data-source'

async function main(): Promise<void> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize()
  }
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
