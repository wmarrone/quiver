/** Environment for a coverage child. The parent env contributes PATH and HOME only. */

export const CHILD_PARENT_KEYS = ['PATH', 'HOME'] as const

export const INTEGRATION_ENV_KEYS = [
  'DB_HOST',
  'DB_PORT',
  'DB_USER',
  'DB_PASSWORD',
  'DB_NAME',
  'QUIVER_INTEGRATION_DB',
] as const

export type MeasureChildPaths = {
  sourceConfig: string
  reportsDirectory: string
  packageRoot: string
  include: string
}

export function coverageChildEnv(
  parent: NodeJS.ProcessEnv,
  measure: MeasureChildPaths,
  integration?: Record<string, string | undefined>,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { TZ: 'UTC' }
  for (const key of CHILD_PARENT_KEYS) {
    const value = parent[key]
    if (value != null) env[key] = value
  }
  env.MEASURE_SOURCE_CONFIG = measure.sourceConfig
  env.MEASURE_REPORTS_DIR = measure.reportsDirectory
  env.MEASURE_PACKAGE_ROOT = measure.packageRoot
  env.MEASURE_COVERAGE_INCLUDE = measure.include
  if (integration != null) {
    for (const key of INTEGRATION_ENV_KEYS) {
      const value = integration[key]
      if (value != null && value.length > 0) env[key] = value
    }
  }
  return env
}

/** Refusal text never includes the database name. */
export function assertDisposableDatabase(dbName: string): void {
  if (!/test|integration/i.test(dbName)) {
    throw new Error(
      'Refusing to run integration coverage: DB_NAME must contain "test" or "integration".',
    )
  }
}
