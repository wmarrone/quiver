import { percent, sumRollups, type FileRollup } from './coverage.js'
import type { FileLines } from './sloc.js'
import {
  LOW_BRANCH_PERCENT,
  SUBSYSTEMS,
  matchAlarm,
  matchSubsystem,
  matchTestSubsystem,
  residualRisk,
  type ResidualRating,
  type SubsystemDef,
} from './subsystems.js'

export type SubsystemRow = {
  id: string
  wbs: string
  criticality: SubsystemDef['criticality']
  productionLines: number
  testFiles: number
  linesPercent: number | null
  branchesPercent: number | null
  denialTests: number
  untestedGuardedRoutes: string[]
  integrationSuites: number
  coverageGated: boolean
  alarms: string[]
  residual: { rating: ResidualRating; reason: string }
}

export function buildSubsystemRows(input: {
  files: FileLines[]
  terraformLines: number
  coverage: FileRollup[] | null
  untestedGuardedRoutes: string[]
  denialTestPaths: string[]
  integrationFiles: string[]
  gatedCoveragePaths: string[]
  alarmNames: string[]
}): SubsystemRow[] {
  return SUBSYSTEMS.map((subsystem) => {
    const productionLines =
      subsystem.id === 'hipaa-infra'
        ? input.terraformLines
        : input.files
            .filter((file) => !file.test && matchSubsystem(file.path)?.id === subsystem.id)
            .reduce((total, file) => total + file.lines, 0)
    const testFiles = input.files.filter(
      (file) => file.test && matchTestSubsystem(file.path)?.id === subsystem.id,
    ).length
    const covered =
      input.coverage?.filter((file) => matchSubsystem(file.path)?.id === subsystem.id) ?? []
    const totals = input.coverage == null ? null : sumRollups(covered)
    const untested = input.untestedGuardedRoutes.filter(
      (route) => matchSubsystem(route)?.id === subsystem.id,
    )
    const denialTests = input.denialTestPaths.filter(
      (test) => matchTestSubsystem(test)?.id === subsystem.id,
    ).length
    const integrationSuites = input.integrationFiles.filter((file) =>
      subsystem.integrationDirs.some((dir) => file.startsWith(`tests/integration/${dir}/`)),
    ).length
    const coverageGated = input.gatedCoveragePaths.some(
      (gate) => matchSubsystem(gate)?.id === subsystem.id,
    )
    const alarms = input.alarmNames.filter((name) => matchAlarm(name)?.id === subsystem.id)
    const branchPercent =
      totals == null ? null : percent(totals.branchesCovered, totals.branchesTotal)
    return {
      id: subsystem.id,
      wbs: subsystem.wbs,
      criticality: subsystem.criticality,
      productionLines,
      testFiles,
      linesPercent: totals == null ? null : percent(totals.linesCovered, totals.linesTotal),
      branchesPercent: branchPercent,
      denialTests,
      untestedGuardedRoutes: untested,
      integrationSuites,
      coverageGated,
      alarms,
      residual: residualRisk({
        criticality: subsystem.criticality,
        branchPercent,
        untestedGuardedRoutes: untested.length,
      }),
    }
  })
}

export function unmappedProduction(files: FileLines[]): {
  lines: number
  top: { bucket: string; lines: number }[]
} {
  const buckets = new Map<string, number>()
  let lines = 0
  for (const file of files) {
    if (file.test || matchSubsystem(file.path)) continue
    lines += file.lines
    const bucket = file.path.split('/').slice(0, 4).join('/')
    buckets.set(bucket, (buckets.get(bucket) ?? 0) + file.lines)
  }
  const top = [...buckets.entries()]
    .map(([bucket, bucketLines]) => ({ bucket, lines: bucketLines }))
    .sort((left, right) => right.lines - left.lines)
    .slice(0, 8)
  return { lines, top }
}

export { LOW_BRANCH_PERCENT }
