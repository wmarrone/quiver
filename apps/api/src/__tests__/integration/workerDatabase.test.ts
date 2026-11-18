import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(__dirname, '../../../../..')

type WorkerModule = {
  assignWorkerDatabase: (env: NodeJS.ProcessEnv) => void
  assistantSettingsLockName: (schema?: string) => string
  integrationWorkerDbName: (prefix: string, workerId: number) => string
  provisionWorkerDatabases: (
    names: readonly string[],
    provision: (name: string) => Promise<void>,
  ) => Promise<void>
}

type RuntimeModule = {
  integrationTestRuntime: (env?: NodeJS.ProcessEnv) => {
    pool: 'forks' | undefined
    isolate: true | undefined
    fileParallelism: boolean
    maxWorkers: number | undefined
    enforceCoverageThresholds: boolean
  }
}

async function loadWorkers(): Promise<WorkerModule> {
  return import(pathToFileURL(path.join(repoRoot, 'tests/integration/workerDatabase.ts')).href)
}

async function loadRuntime(): Promise<RuntimeModule> {
  return import(
    pathToFileURL(path.join(repoRoot, 'tests/integration/integrationShardRuntime.ts')).href
  )
}

describe('integration worker databases', () => {
  it('refuses a prefix that is not a disposable test database', async () => {
    const { integrationWorkerDbName } = await loadWorkers()
    expect(() => integrationWorkerDbName('prod', 1)).toThrow(/disposable/)
  })

  it('names worker k from the shard prefix', async () => {
    const { integrationWorkerDbName } = await loadWorkers()
    expect(integrationWorkerDbName('quiver_integration', 1)).toBe('quiver_integration_w1')
    expect(integrationWorkerDbName('quiver_integration', 2)).toBe('quiver_integration_w2')
  })

  it('throws when the shard flag cannot resolve a worker database', async () => {
    const { assignWorkerDatabase } = await loadWorkers()
    const base = { QUIVER_INTEGRATION_SHARD: '1', DB_NAME: 'quiver_integration' }
    expect(() => assignWorkerDatabase({ ...base })).toThrow(/INTEGRATION_WORKERS/)
    expect(() => assignWorkerDatabase({ ...base, INTEGRATION_WORKERS: '2' })).toThrow(
      /VITEST_POOL_ID/,
    )
    expect(() =>
      assignWorkerDatabase({ ...base, INTEGRATION_WORKERS: '2', VITEST_POOL_ID: 'nope' }),
    ).toThrow(/VITEST_POOL_ID/)
    expect(() =>
      assignWorkerDatabase({ ...base, INTEGRATION_WORKERS: '2', VITEST_POOL_ID: '3' }),
    ).toThrow(/outside/)
    const untouched = { ...base, INTEGRATION_WORKERS: '2', VITEST_POOL_ID: '0' }
    expect(() => assignWorkerDatabase(untouched)).toThrow(/VITEST_POOL_ID/)
    expect(untouched.DB_NAME).toBe('quiver_integration')
  })

  it('points the worker at its own database', async () => {
    const { assignWorkerDatabase } = await loadWorkers()
    const env = {
      QUIVER_INTEGRATION_SHARD: '1',
      INTEGRATION_WORKERS: '2',
      VITEST_POOL_ID: '2',
      DB_NAME: 'quiver_integration',
    }
    assignWorkerDatabase(env)
    expect(env.DB_NAME).toBe('quiver_integration_w2')
  })

  it('leaves a non-shard run on the shared database name', async () => {
    const { assignWorkerDatabase } = await loadWorkers()
    const env = { DB_NAME: 'quiver_integration' }
    assignWorkerDatabase(env)
    expect(env.DB_NAME).toBe('quiver_integration')
  })

  it('provisions worker databases one at a time', async () => {
    const { provisionWorkerDatabases } = await loadWorkers()
    const events: string[] = []
    let open = 0
    await provisionWorkerDatabases(
      ['quiver_integration_w1', 'quiver_integration_w2'],
      async (name) => {
        if (open !== 0) throw new Error('overlap')
        open += 1
        events.push(`start ${name}`)
        await Promise.resolve()
        events.push(`end ${name}`)
        open -= 1
      },
    )
    expect(events).toEqual([
      'start quiver_integration_w1',
      'end quiver_integration_w1',
      'start quiver_integration_w2',
      'end quiver_integration_w2',
    ])
  })

  it('includes the schema in the assistant settings lock name', async () => {
    const { assistantSettingsLockName } = await loadWorkers()
    expect(assistantSettingsLockName('quiver_integration_w1')).toBe(
      'quiver_assistant_settings_quiver_integration_w1',
    )
    expect(() => assistantSettingsLockName(undefined)).toThrow(/DB_NAME/)
  })
})

describe('integration shard runtime', () => {
  it('pins forks and isolate when the shard flag is set', async () => {
    const { integrationTestRuntime } = await loadRuntime()
    expect(
      integrationTestRuntime({ QUIVER_INTEGRATION_SHARD: '1', INTEGRATION_WORKERS: '2' }),
    ).toMatchObject({
      pool: 'forks',
      isolate: true,
      fileParallelism: true,
      maxWorkers: 2,
      enforceCoverageThresholds: false,
    })
  })

  it('turns file parallelism off without the shard flag', async () => {
    const { integrationTestRuntime } = await loadRuntime()
    expect(integrationTestRuntime({})).toMatchObject({
      pool: undefined,
      isolate: undefined,
      fileParallelism: false,
      enforceCoverageThresholds: true,
    })
  })

  it('refuses a shard run that does not set INTEGRATION_WORKERS', async () => {
    const { integrationTestRuntime } = await loadRuntime()
    expect(() => integrationTestRuntime({ QUIVER_INTEGRATION_SHARD: '1' })).toThrow(
      /INTEGRATION_WORKERS/,
    )
  })
})
