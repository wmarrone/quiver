import {
  packageIdFor,
  percent,
  sumRollups,
  weightedBranchPercent,
  type FileRollup,
} from './coverage.js'
import type { MethodStampInput } from './methodStamp.js'
import { compositeScore, type DimensionScore } from './score.js'
import { domainScopeLines, type SlocReport } from './sloc.js'

export const PACKAGE_SCOPE_IDS = [
  'api',
  'web',
  'apex',
  'care',
  'types',
  'core-ui',
  'api-client',
] as const

export type WeeklyRun = {
  id: string
  startedAt: string
  endedAt: string
  runnerLabel: string
}

export type SnapshotCommit = { sha: string; committedAt: string }

export type PackageSloc = {
  id: string
  prod: number
  test: number
  files: number
  entities: number
}

export type WeeklySnapshot = {
  commitSha: string
  commitDate: string
  measuredOn: string
  dirty: boolean
  methodStamp: string
  methodStampInputs: MethodStampInput
  commits: SnapshotCommit[]
  run: WeeklyRun
  sloc: {
    prod: number
    test: number
    files: number
    entities: number
    packages: PackageSloc[]
    domains: { name: string; prod: number; test: number }[]
  }
  coverage: {
    linesPercent: number | null
    branchesPercent: number | null
    packages: { id: string; linesPercent: number | null; branchesPercent: number | null }[]
  } | null
  hardening: { id: string; score: number | null; valueSource: 'measured' | 'override' }[]
  hardeningTotalWeekly: number | null
  rebuild: {
    effortLow: number
    effortHigh: number
    usdLow: number
    usdHigh: number
  }
}

export type ValuationOverrides = {
  integrity: number
  security: number
  rebuildEffortLow: number
  rebuildEffortHigh: number
  rebuildUsdLow: number
  rebuildUsdHigh: number
}

function sumLines(files: { lines: number }[]): number {
  return files.reduce((total, file) => total + file.lines, 0)
}

export function packageSloc(sloc: SlocReport): PackageSloc[] {
  return PACKAGE_SCOPE_IDS.map((id) => {
    const matched = sloc.typescriptFiles.filter((file) => packageIdFor(file.path) === id)
    return {
      id,
      prod: sumLines(matched.filter((file) => !file.test)),
      test: sumLines(matched.filter((file) => file.test)),
      files: matched.length,
      entities: id === 'api' ? sloc.entities : 0,
    }
  })
}

function linesPercent(files: FileRollup[]): number | null {
  const total = files.reduce((sum, file) => sum + file.linesTotal, 0)
  if (total === 0) return null
  const covered = files.reduce((sum, file) => sum + file.linesCovered, 0)
  return (covered / total) * 100
}

export function buildWeeklySnapshot(input: {
  commitSha: string
  commitDate: string
  dirty: boolean
  methodStamp: string
  methodStampInputs: MethodStampInput
  commits?: SnapshotCommit[]
  run: WeeklyRun
  sloc: SlocReport
  coverageFiles: FileRollup[] | null
  dimensions: DimensionScore[]
  overrides: ValuationOverrides
  audit?: unknown
}): WeeklySnapshot {
  void input.audit
  const coverageFiles = input.coverageFiles ?? []
  const packageIds = ['api', 'web', 'apex', 'care', 'types', 'core-ui', 'api-client']
  const coveragePackages = packageIds.map((id) => {
    const totals = sumRollups(coverageFiles.filter((file) => packageIdFor(file.path) === id))
    return {
      id,
      linesPercent: percent(totals.linesCovered, totals.linesTotal),
      branchesPercent: percent(totals.branchesCovered, totals.branchesTotal),
    }
  })
  const hardening = input.dimensions.map((dimension) => {
    if (dimension.id === 'integrity') {
      return {
        id: dimension.id,
        score: input.overrides.integrity,
        valueSource: 'override' as const,
      }
    }
    if (dimension.id === 'security') {
      return { id: dimension.id, score: input.overrides.security, valueSource: 'override' as const }
    }
    return { id: dimension.id, score: dimension.score, valueSource: 'measured' as const }
  })
  const scores = hardening.map((dimension) => dimension.score)
  const total = scores.length === 8 ? compositeScore(scores) : null
  return {
    commitSha: input.commitSha,
    commitDate: input.commitDate,
    measuredOn: input.commitDate.slice(0, 10),
    dirty: input.dirty,
    methodStamp: input.methodStamp,
    methodStampInputs: input.methodStampInputs,
    commits: input.commits ?? [],
    run: {
      id: input.run.id,
      startedAt: input.run.startedAt,
      endedAt: input.run.endedAt,
      runnerLabel: 'ubuntu-24.04',
    },
    sloc: {
      prod: input.sloc.productionLines,
      test: input.sloc.testLines,
      files: input.sloc.totalFiles,
      entities: input.sloc.entities,
      packages: packageSloc(input.sloc),
      domains: domainScopeLines(input.sloc.typescriptFiles).map((domain) => ({
        name: domain.area,
        prod: domain.prod,
        test: domain.test,
      })),
    },
    coverage:
      input.coverageFiles == null
        ? null
        : {
            linesPercent: linesPercent(input.coverageFiles),
            branchesPercent: weightedBranchPercent(input.coverageFiles),
            packages: coveragePackages,
          },
    hardening,
    hardeningTotalWeekly: total,
    rebuild: {
      effortLow: input.overrides.rebuildEffortLow,
      effortHigh: input.overrides.rebuildEffortHigh,
      usdLow: input.overrides.rebuildUsdLow,
      usdHigh: input.overrides.rebuildUsdHigh,
    },
  }
}

export function snapshotForCompare(snapshot: WeeklySnapshot): unknown {
  const { run: _run, ...rest } = snapshot
  return rest
}
