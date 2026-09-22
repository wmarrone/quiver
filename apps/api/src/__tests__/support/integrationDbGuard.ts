/**
 * Safety guard for database-backed integration tests.
 *
 * Integration-flavoured suites (`*.integration.test.ts` and everything under
 * `tests/integration/**`) create and mutate real rows via `AppDataSource`.
 * They are gated behind `QUIVER_INTEGRATION_DB=1`, but nothing used to stop
 * that flag from being pointed at the local **dev** database — running
 * `QUIVER_INTEGRATION_DB=1 pnpm test` without sourcing `.env.test` defaults to
 * `quiver_dev` (see `apps/api/.env`) and litters it with test orgs.
 *
 * This guard fails fast unless the target database is an explicitly
 * disposable test database (its name contains `test` or `integration`, e.g.
 * `quiver_test` from docker-compose.test.yml, or `quiver_integration` in CI).
 */

export function isIntegrationDbEnabled(): boolean {
  return process.env.QUIVER_INTEGRATION_DB === '1'
}

/**
 * CI must run the integration suite. A missing flag used to become `describe.skip`
 * and a green job. Local runs without `CI` still skip.
 */
export function assertIntegrationEnabledInCi(): void {
  const ci = process.env.CI
  const inCi = ci === 'true' || ci === '1'
  if (!inCi || isIntegrationDbEnabled()) {
    return
  }
  throw new Error(
    'Integration tests did not run: CI is set but QUIVER_INTEGRATION_DB is not 1.',
  )
}

/** A database name is considered a safe, disposable test target if it mentions test/integration. */
const SAFE_TEST_DB_NAME = /(test|integration)/i

export function isSafeIntegrationDbName(dbName: string | undefined): boolean {
  return dbName != null && SAFE_TEST_DB_NAME.test(dbName)
}

/**
 * Throws when integration tests are enabled but the configured database does
 * not look like a dedicated test database. No-op when integration tests are
 * disabled (plain `pnpm test`).
 */
export function assertIntegrationDbSafe(): void {
  if (!isIntegrationDbEnabled()) {
    return
  }
  const dbName = process.env.DB_NAME ?? 'quiver_dev'
  if (isSafeIntegrationDbName(dbName)) {
    return
  }
  const host = process.env.DB_HOST ?? '127.0.0.1'
  const port = process.env.DB_PORT ?? '3306'
  throw new Error(
    [
      `[integration-guard] Refusing to run integration tests (QUIVER_INTEGRATION_DB=1) against`,
      `database "${dbName}" on ${host}:${port}.`,
      ``,
      `Integration suites CREATE and MUTATE data, so they must target a dedicated, disposable`,
      `test database whose name contains "test" or "integration" (e.g. "quiver_test" from`,
      `apps/api/docker-compose.test.yml, or "quiver_integration" in CI).`,
      ``,
      `To run them locally:`,
      `  docker compose -f apps/api/docker-compose.test.yml up -d`,
      `  cp apps/api/.env.test.example apps/api/.env.test`,
      `  set -a && source apps/api/.env.test && set +a`,
      `  QUIVER_INTEGRATION_DB=1 pnpm test   # or: pnpm test:integration`,
    ].join('\n'),
  )
}
