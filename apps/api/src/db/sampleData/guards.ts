import { getEnvName } from '../../config/env'

export function assertSampleDataEnvAllowed(): void {
  const env = getEnvName()
  if (env !== 'dev' && env !== 'test') {
    throw new Error(
      `[sample-data] Refusing to run: QUIVER_ENV/ENV_NAME must be "dev" or "test" (got "${env}").`,
    )
  }
}

export function assertNotProductionDb(dbName: string): void {
  if (/prod/i.test(dbName)) {
    throw new Error(
      `[sample-data] Refusing to run against a database whose name looks like production: "${dbName}".`,
    )
  }
}

export function logTarget(opts: {
  host: string
  port: string | number
  dbName: string
  envName: string
  dryRun: boolean
}): void {
  console.log(
    `[sample-data] target: ${opts.host}:${opts.port} db="${opts.dbName}" QUIVER_ENV=${opts.envName}`,
  )
  console.log(
    `[sample-data] mode: ${opts.dryRun ? 'DRY RUN (config.dryRun=true — no writes)' : 'WRITE (config.dryRun=false)'}`,
  )
}
