import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  mergeCoverage,
  rollupCoverage,
  toRepoRelative,
  type CoverageJson,
  type FileRollup,
} from './coverage.js'
import { assertDisposableDatabase, coverageChildEnv } from './coverageEnv.js'
import { runProcess } from './process.js'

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

export type CoverageRunTarget = {
  id: string
  cwd: string
  sourceConfig: string
  include: string[]
  integration: boolean
}

function isCoverageJson(value: unknown): value is CoverageJson {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return false
  return true
}

function resolveTarget(
  repoRoot: string,
  target: CoverageRunTarget,
  absolute: boolean,
): CoverageRunTarget {
  if (absolute) return target
  return {
    ...target,
    cwd: path.join(repoRoot, target.cwd),
    sourceConfig: path.join(repoRoot, target.sourceConfig),
  }
}

export async function runCoverage(
  repoRoot: string,
  options: {
    integration: boolean
    env?: NodeJS.ProcessEnv
    targets?: CoverageRunTarget[]
    absoluteTargets?: boolean
    processCwd?: string
  },
): Promise<{ files: FileRollup[]; integrationMeasured: boolean }> {
  const selected = (options.targets ?? COVERAGE_TARGETS).filter(
    (target) => options.integration || !target.integration,
  )
  const wrapper = fileURLToPath(new URL('./vitest.measure.config.ts', import.meta.url))
  let apiCoverage: CoverageJson = {}
  let sawApi = false
  const other: FileRollup[] = []

  for (const raw of selected) {
    const target = resolveTarget(repoRoot, raw, options.absoluteTargets === true)
    const reportsDirectory = path.join(repoRoot, 'coverage', 'measure', target.id)
    await mkdir(reportsDirectory, { recursive: true })
    process.stderr.write(`\n[measure] coverage: ${target.id}\n`)
    const integration = target.integration ? await integrationEnv(repoRoot) : undefined
    const env = coverageChildEnv(
      options.env ?? process.env,
      {
        sourceConfig: target.sourceConfig,
        reportsDirectory,
        packageRoot: target.cwd,
        include: target.include.join(','),
      },
      integration,
    )
    const result = await runProcess(
      'pnpm',
      ['exec', 'vitest', 'run', '--config', wrapper, '--coverage'],
      { cwd: options.processCwd ?? target.cwd, env, inherit: true },
    )
    if (result.code !== 0) {
      throw new Error(`coverage run failed for ${target.id} (exit ${result.code})`)
    }
    const parsed = await readCoverage(path.join(reportsDirectory, 'coverage-final.json'), target.id)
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

async function integrationEnv(repoRoot: string): Promise<Record<string, string>> {
  const testEnv = parseEnvFile(await readFile(path.join(repoRoot, 'apps/api/.env.test'), 'utf8'))
  if (testEnv.QUIVER_INTEGRATION_DB !== '1') {
    throw new Error('apps/api/.env.test must set QUIVER_INTEGRATION_DB=1 for --integration')
  }
  assertDisposableDatabase(testEnv.DB_NAME ?? '')
  return testEnv
}

async function readCoverage(coveragePath: string, id: string): Promise<CoverageJson> {
  const parsed: unknown = JSON.parse(await readFile(coveragePath, 'utf8'))
  if (!isCoverageJson(parsed)) throw new Error(`coverage JSON for ${id} was not an object`)
  return parsed
}

function relativize(coverage: CoverageJson, repoRoot: string): FileRollup[] {
  const relative: CoverageJson = {}
  for (const [file, data] of Object.entries(coverage)) {
    relative[toRepoRelative(file, repoRoot)] = data
  }
  return rollupCoverage(relative)
}
