export type IntegrationShardRuntime = {
  shard: boolean
  pool: 'forks' | undefined
  isolate: true | undefined
  fileParallelism: boolean
  maxWorkers: number | undefined
  enforceCoverageThresholds: boolean
}

/** Shard runs isolate workers. A run without the flag stays on one schema. */
export function integrationTestRuntime(
  env: NodeJS.ProcessEnv = process.env,
): IntegrationShardRuntime {
  if (env.QUIVER_INTEGRATION_SHARD !== '1') {
    return {
      shard: false,
      pool: undefined,
      isolate: undefined,
      fileParallelism: false,
      maxWorkers: undefined,
      enforceCoverageThresholds: true,
    }
  }
  const raw = env.INTEGRATION_WORKERS
  if (raw == null || !/^[1-9][0-9]*$/.test(raw)) {
    throw new Error('INTEGRATION_WORKERS is unset or not a positive integer')
  }
  return {
    shard: true,
    pool: 'forks',
    isolate: true,
    fileParallelism: true,
    maxWorkers: Number(raw),
    enforceCoverageThresholds: false,
  }
}
