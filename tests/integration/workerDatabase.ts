import { isSafeIntegrationDbName } from '../../apps/api/src/__tests__/support/integrationDbGuard'

const IDENTIFIER = /^[A-Za-z0-9_]+$/

/**
 * Worker `k` uses `${prefix}_w${k}`. The prefix is the shard's `DB_NAME`.
 * A name that is not a safe test database is refused before any CREATE DATABASE.
 */
export function integrationWorkerDbName(prefix: string, workerId: number): string {
  if (!Number.isInteger(workerId) || workerId < 1) {
    throw new Error('worker id must be a positive integer')
  }
  const name = `${prefix}_w${workerId}`
  if (!IDENTIFIER.test(name) || !isSafeIntegrationDbName(name)) {
    throw new Error('refusing to create a database whose name is not a disposable test database')
  }
  return name
}

export function readIntegrationWorkerCount(env: NodeJS.ProcessEnv): number {
  const raw = env.INTEGRATION_WORKERS
  if (raw == null || !/^[1-9][0-9]*$/.test(raw)) {
    throw new Error('INTEGRATION_WORKERS is unset or not a positive integer')
  }
  return Number(raw)
}

export function workerDatabaseNames(prefix: string, workerCount: number): string[] {
  return Array.from({ length: workerCount }, (_, index) =>
    integrationWorkerDbName(prefix, index + 1),
  )
}

/**
 * Under the shard flag, point this process at its own database.
 * A worker that cannot resolve a safe name throws and leaves `DB_NAME` unchanged.
 */
export function assignWorkerDatabase(env: NodeJS.ProcessEnv): void {
  if (env.QUIVER_INTEGRATION_SHARD !== '1') return
  const workers = readIntegrationWorkerCount(env)
  const rawPool = env.VITEST_POOL_ID
  if (rawPool == null || !/^[1-9][0-9]*$/.test(rawPool)) {
    throw new Error('VITEST_POOL_ID is missing or non-numeric')
  }
  const poolId = Number(rawPool)
  if (poolId < 1 || poolId > workers) {
    throw new Error('VITEST_POOL_ID is outside 1..INTEGRATION_WORKERS')
  }
  const prefix = env.DB_NAME
  if (prefix == null || prefix.length === 0) {
    throw new Error('DB_NAME prefix is unset')
  }
  env.DB_NAME = integrationWorkerDbName(prefix, poolId)
}

/**
 * Run each worker database's provision to completion before the next one starts.
 * The callback must create the database, migrate it, and close it.
 */
export async function provisionWorkerDatabases(
  names: readonly string[],
  provision: (name: string) => Promise<void>,
): Promise<void> {
  if (names.length === 0) {
    throw new Error('INTEGRATION_WORKERS did not produce any databases')
  }
  let busy = false
  for (const name of names) {
    if (busy) throw new Error('worker database provisioning overlapped')
    busy = true
    try {
      await provision(name)
    } finally {
      busy = false
    }
  }
}

/** MySQL named locks are 64 characters. The schema keeps each worker's lock private. */
export function assistantSettingsLockName(schema = process.env.DB_NAME): string {
  if (schema == null || !IDENTIFIER.test(schema)) {
    throw new Error('DB_NAME is required to name the assistant settings lock')
  }
  const name = `quiver_assistant_settings_${schema}`
  if (name.length > 64) {
    throw new Error('assistant settings lock name is longer than 64 characters')
  }
  return name
}
