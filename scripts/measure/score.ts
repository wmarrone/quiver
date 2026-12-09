import type { CoverageGate } from './signals.js'
import type { Criticality } from './subsystems.js'

/** Weighted branch percent at or above this scores 1 on test depth. Below scores 0. */
export const BRANCH_FOR_SCORE_1 = 25
/** Weighted branch percent at or above this scores 2. Coverage alone cannot score 3. */
export const BRANCH_FOR_SCORE_2 = 50
/** Share of production-src commits that also change a test. Required, with score 2, to score 3. */
export const COMMIT_RATIO_FOR_SCORE_3 = 0.7
export const DOMAIN_BRANCH_WEIGHT = 0.7

/** Untested guarded routes / guarded routes at or below this scores 2. Zero gaps scores 3. */
export const GAP_RATIO_FOR_SCORE_2 = 0.25
/** At or below this scores 1. Above this scores 0. */
export const GAP_RATIO_FOR_SCORE_1 = 0.6

export const MYSQL_SUITES_FOR_SCORE_2 = 5

export const ZOD_SCHEMAS_FOR_SCORE_2 = 10
export const AUTOMATED_TIER_SHARE_FOR_SCORE_3 = 0.5

export const ALARMS_FOR_SCORE_1 = 5
export const ALARMS_FOR_SCORE_2 = 15
export const BACKUP_DAYS_FOR_SCORE_1 = 7
export const BACKUP_DAYS_FOR_SCORE_2 = 35
export const VERSIONED_BUCKETS_FOR_SCORE_2 = 3

export const ADJUST_DISCOUNT_BELOW = 40
export const ADJUST_FLAT_BELOW = 60
export const ADJUST_SMALL_UPLIFT_BELOW = 80

export type ScoreResult = { score: number | null; evidence: string }

export function scoreTestDepth(input: {
  weightedBranchPercent: number | null
  commitRatio: number | null
}): ScoreResult {
  if (input.weightedBranchPercent == null) {
    return { score: null, evidence: 'coverage not measured' }
  }
  let score = 0
  if (input.weightedBranchPercent >= BRANCH_FOR_SCORE_2) score = 2
  else if (input.weightedBranchPercent >= BRANCH_FOR_SCORE_1) score = 1
  const ratio = input.commitRatio
  if (score === 2 && ratio != null && ratio >= COMMIT_RATIO_FOR_SCORE_3) score = 3
  const ratioText =
    ratio == null
      ? 'commit ratio not measured'
      : `test-accompanied commits ${(ratio * 100).toFixed(1)}%`
  return {
    score,
    evidence: `weighted branch ${input.weightedBranchPercent.toFixed(1)}% (services and cdr at ${DOMAIN_BRANCH_WEIGHT}); ${ratioText}`,
  }
}

export function scoreNegativePath(input: { guarded: number; untested: number }): ScoreResult {
  if (input.guarded === 0) {
    return { score: 0, evidence: 'no guarded route modules detected' }
  }
  const gapRatio = input.untested / input.guarded
  let score = 0
  if (input.untested === 0) score = 3
  else if (gapRatio <= GAP_RATIO_FOR_SCORE_2) score = 2
  else if (gapRatio <= GAP_RATIO_FOR_SCORE_1) score = 1
  return {
    score,
    evidence: `${input.untested} of ${input.guarded} guarded route modules have no 403 denial test`,
  }
}

export function scoreIntegration(input: {
  mysqlSuites: number
  browserE2e: boolean
  smoke: boolean
}): ScoreResult {
  let score = 0
  if (input.mysqlSuites >= MYSQL_SUITES_FOR_SCORE_2 && input.smoke && input.browserE2e) score = 3
  else if (input.mysqlSuites >= MYSQL_SUITES_FOR_SCORE_2 && input.smoke) score = 2
  else if (input.mysqlSuites > 0 || input.smoke) score = 1
  const e2e = input.browserE2e ? 'browser e2e present' : 'no browser e2e'
  const smoke = input.smoke ? 'post-deploy smoke present' : 'no post-deploy smoke'
  return { score, evidence: `${input.mysqlSuites} MySQL integration suites; ${smoke}; ${e2e}` }
}

export function scoreCi(input: {
  prLint: boolean
  prTypecheck: boolean
  prUnit: boolean
  prIntegration: boolean
  prMigrationLint: boolean
  prTerraform: boolean
  deployIntegration: boolean
  dependencyScan: boolean
  coverageGate: CoverageGate
}): ScoreResult {
  const prCore = input.prLint && input.prTypecheck && input.prUnit
  if (!prCore) {
    return { score: 0, evidence: 'PR path is missing lint, typecheck, or unit tests' }
  }
  const prStrong = input.prIntegration && input.prMigrationLint && input.prTerraform
  if (!prStrong) {
    return { score: 1, evidence: 'PR path runs lint, typecheck, and unit tests' }
  }
  const deployParity =
    input.deployIntegration && input.dependencyScan && input.coverageGate === 'repo-wide'
  if (deployParity) {
    return {
      score: 3,
      evidence:
        'PR gates include integration, migration lint, and terraform; deploy path re-runs integration; dependency scan and a repo-wide coverage gate are in CI',
    }
  }
  return {
    score: 2,
    evidence: `PR path runs integration, migration lint, and terraform validate; deploy integration ${input.deployIntegration ? 'yes' : 'no'}; dependency scan ${input.dependencyScan ? 'yes' : 'no'}; coverage gate ${input.coverageGate}`,
  }
}

export function scoreStatic(input: {
  strict: boolean
  zodSchemaFiles: number
  migrationLintInCi: boolean
  automated: number
  reviewable: number
  aspirational: number
}): ScoreResult {
  if (!input.strict) {
    return { score: 0, evidence: 'TypeScript strict is off' }
  }
  const tierTotal = input.automated + input.reviewable + input.aspirational
  const autoShare = tierTotal === 0 ? 0 : input.automated / tierTotal
  let score = 1
  if (input.zodSchemaFiles >= ZOD_SCHEMAS_FOR_SCORE_2 && input.migrationLintInCi) score = 2
  if (score === 2 && autoShare >= AUTOMATED_TIER_SHARE_FOR_SCORE_3) score = 3
  return {
    score,
    evidence: `strict; ${input.zodSchemaFiles} Zod schema files; migration lint in CI ${input.migrationLintInCi ? 'yes' : 'no'}; automated tier ${(autoShare * 100).toFixed(1)}% (${input.automated}/${tierTotal})`,
  }
}

export function scoreOperations(input: {
  alarms: number
  prodBackupRetentionDays: number | null
  prodDeletionProtection: boolean
  versionedBuckets: number
  wafOrGuardDuty: boolean
}): ScoreResult {
  const evidence = `${input.alarms} CloudWatch alarms; prod backup retention ${input.prodBackupRetentionDays ?? 'n/m'} days; deletion protection ${input.prodDeletionProtection ? 'yes' : 'no'}; ${input.versionedBuckets} versioned buckets; WAF or env GuardDuty ${input.wafOrGuardDuty ? 'yes' : 'no'}`
  if (input.prodBackupRetentionDays == null) {
    return { score: null, evidence }
  }
  const backup = input.prodBackupRetentionDays
  const base =
    input.alarms >= ALARMS_FOR_SCORE_1 &&
    backup >= BACKUP_DAYS_FOR_SCORE_1 &&
    input.versionedBuckets >= 1
  if (!base) return { score: 0, evidence }
  const strong =
    input.alarms >= ALARMS_FOR_SCORE_2 &&
    backup >= BACKUP_DAYS_FOR_SCORE_2 &&
    input.prodDeletionProtection &&
    input.versionedBuckets >= VERSIONED_BUCKETS_FOR_SCORE_2
  if (!strong) return { score: 1, evidence }
  if (input.wafOrGuardDuty) return { score: 3, evidence }
  return { score: 2, evidence }
}

export type DimensionId =
  | 'test-depth'
  | 'negative-path'
  | 'integration'
  | 'ci'
  | 'static'
  | 'integrity'
  | 'security'
  | 'operations'

export type DimensionScore = {
  id: DimensionId
  title: string
  mode: 'auto' | 'judgment'
  score: number | null
  evidence: string
}

export const DIMENSION_TITLES: Record<DimensionId, string> = {
  'test-depth': 'Test depth and coverage',
  'negative-path': 'Negative-path and authorization testing',
  integration: 'Integration realism',
  ci: 'CI enforcement',
  static: 'Static and contract guarantees',
  integrity: 'Data integrity and ingest resilience',
  security: 'Security and PHI controls',
  operations: 'Operational resilience',
}

/** H = sum / 24 × 100. Null when any dimension, including judgment, is unscored. */
export function compositeScore(scores: Array<number | null>): number | null {
  if (scores.length !== 8) {
    throw new Error(`compositeScore expects 8 dimensions, received ${scores.length}`)
  }
  if (scores.some((score) => score == null)) return null
  const sum = scores.reduce<number>((total, score) => total + (score ?? 0), 0)
  return (sum / 24) * 100
}

/** Positive bands are smaller than the discount. See the maintenance doc. */
export function adjustmentPercent(hardeningScore: number): number {
  if (hardeningScore < ADJUST_DISCOUNT_BELOW) return -10
  if (hardeningScore < ADJUST_FLAT_BELOW) return 0
  if (hardeningScore < ADJUST_SMALL_UPLIFT_BELOW) return 5
  return 10
}

export function capAdjustment(
  percent: number,
  input: { openCriticalOrHigh: number; phiOrIngestResidualHigh: boolean },
): { percent: number; notes: string[] } {
  const notes: string[] = []
  let capped = percent
  if (capped > 0 && input.openCriticalOrHigh > 0) {
    capped = 0
    notes.push(`${input.openCriticalOrHigh} open Critical or High finding(s) cap the uplift at 0%`)
  }
  if (capped > 0 && input.phiOrIngestResidualHigh) {
    capped = 0
    notes.push('a phi or ingest subsystem at residual risk High caps the uplift at 0%')
  }
  return { percent: capped, notes }
}

/** The adjusted mid range never exceeds the floor of the high tier. */
export function capToHighTierFloor(adjustedHigh: number, highTierFloor: number): number {
  return Math.min(adjustedHigh, highTierFloor)
}

export function isPhiOrIngest(criticality: Criticality): boolean {
  return criticality === 'phi' || criticality === 'ingest'
}
