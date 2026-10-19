import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import {
  mergeCoverage,
  rollupCoverage,
  toRepoRelative,
  type CoverageJson,
  type FileRollup,
} from './coverage'
import { runProcess } from './process'

const INTEGRATION_ENV_KEYS = [
  'DB_HOST',
  'DB_PORT',
  'DB_USER',
  'DB_PASSWORD',
  'DB_NAME',
  'QUIVER_INTEGRATION_DB',
] as const

/** Minimal KEY=VALUE reader so the integration run can target `.env.test` without printing it. */
export function parseEnvFile(text: string): Record<string, string> {
  const values: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (trimmed.length === 0 || trimmed.startsWith('#')) continue
    const separator = trimmed.indexOf('=')
    if (separator <= 0) continue
    const key = trimmed.slice(0, separator).trim()
    let value = trimmed.slice(separator + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    values[key] = value
  }
  return values
}

export type CoverageTarget = {
  id: string
  /** Working directory relative to the repo root. Vitest root follows the package config. */
  cwd: string
  sourceConfig: string
  include: string[]
  integration: boolean
}

export const COVERAGE_TARGETS: CoverageTarget[] = [
  {
    id: 'types',
    cwd: 'packages/types',
    sourceConfig: 'packages/types/vitest.config.ts',
    include: ['src/**'],
    integration: false,
  },
  {
    id: 'api-client',
    cwd: 'packages/api-client',
    sourceConfig: 'packages/api-client/vitest.config.ts',
    include: ['src/**'],
    integration: false,
  },
  {
    id: 'core-ui',
    cwd: 'packages/core-ui',
    sourceConfig: 'packages/core-ui/vitest.config.ts',
    include: ['src/**'],
    integration: false,
  },
  {
    id: 'apex',
    cwd: 'apps/apex',
    sourceConfig: 'apps/apex/vitest.config.ts',
    include: ['src/**'],
    integration: false,
  },
  {
    id: 'web',
    cwd: 'apps/web',
    sourceConfig: 'apps/web/vitest.config.ts',
    include: ['src/**'],
    integration: false,
  },
  {
    id: 'api',
    cwd: 'apps/api',
    sourceConfig: 'apps/api/vitest.config.ts',
    include: ['src/**'],
    integration: false,
  },
  {
    id: 'api-integration',
    cwd: 'apps/api',
    sourceConfig: 'apps/api/vitest.integration.config.ts',
    include: ['apps/api/src/**'],
    integration: true,
  },
]

function isCoverageJson(value: unknown): value is CoverageJson {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return false
  return true
}

export async function runCoverage(
  repoRoot: string,
  options: { integration: boolean },
): Promise<{ files: FileRollup[]; integrationMeasured: boolean }> {
  const targets = COVERAGE_TARGETS.filter((target) => options.integration || !target.integration)
  const wrapper = path.join(repoRoot, 'scripts/measure/vitest.measure.config.ts')
  let apiCoverage: CoverageJson = {}
  let sawApi = false
  const other: FileRollup[] = []

  for (const target of targets) {
    const reportsDirectory = path.join(repoRoot, 'coverage', 'measure', target.id)
    await mkdir(reportsDirectory, { recursive: true })
    process.stderr.write(`\n[measure] coverage: ${target.id}\n`)
    const env = { ...process.env }
    delete env.ASSISTANT_COVERAGE
    env.MEASURE_SOURCE_CONFIG = path.join(repoRoot, target.sourceConfig)
    env.MEASURE_REPORTS_DIR = reportsDirectory
    env.MEASURE_PACKAGE_ROOT = path.join(repoRoot, target.cwd)
    env.MEASURE_COVERAGE_INCLUDE = target.include.join(',')
    if (target.integration) {
      const testEnv = parseEnvFile(
        await readFile(path.join(repoRoot, 'apps/api/.env.test'), 'utf8'),
      )
      for (const key of INTEGRATION_ENV_KEYS) {
        const value = testEnv[key]
        if (value != null && value.length > 0) env[key] = value
      }
      if (env.QUIVER_INTEGRATION_DB !== '1') {
        throw new Error('apps/api/.env.test must set QUIVER_INTEGRATION_DB=1 for --integration')
      }
      const dbName = env.DB_NAME ?? ''
      if (!/test|integration/i.test(dbName)) {
        throw new Error(
          `--integration refused to start: database name "${dbName}" does not look like a disposable test database`,
        )
      }
    }

    const result = await runProcess(
      'pnpm',
      ['exec', 'vitest', 'run', '--config', wrapper, '--coverage'],
      {
        cwd: path.join(repoRoot, target.cwd),
        env,
        inherit: true,
      },
    )
    if (result.code !== 0) {
      throw new Error(`coverage run failed for ${target.id} (exit ${result.code})`)
    }
    const coveragePath = path.join(reportsDirectory, 'coverage-final.json')
    const parsed: unknown = JSON.parse(await readFile(coveragePath, 'utf8'))
    if (!isCoverageJson(parsed)) {
      throw new Error(`coverage JSON for ${target.id} was not an object`)
    }
    if (target.id === 'api' || target.id === 'api-integration') {
      apiCoverage = mergeCoverage(apiCoverage, parsed)
      sawApi = true
    } else {
      other.push(...relativize(parsed, repoRoot))
    }
  }

  const files = [...(sawApi ? relativize(apiCoverage, repoRoot) : []), ...other]
  return { files, integrationMeasured: options.integration }
}

function relativize(coverage: CoverageJson, repoRoot: string): FileRollup[] {
  const relative: CoverageJson = {}
  for (const [file, data] of Object.entries(coverage)) {
    relative[toRepoRelative(file, repoRoot)] = data
  }
  return rollupCoverage(relative)
}
