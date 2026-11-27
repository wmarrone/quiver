import { describe, expect, it } from 'vitest'
import {
  adjustmentPercent,
  capAdjustment,
  capToHighTierFloor,
  compositeScore,
  scoreCi,
  scoreIntegration,
  scoreNegativePath,
  scoreOperations,
  scoreStatic,
  scoreTestDepth,
} from '../score.js'
import { residualRisk } from '../subsystems.js'

const ciStrong = {
  prLint: true,
  prTypecheck: true,
  prUnit: true,
  prIntegration: true,
  prMigrationLint: true,
  prTerraform: true,
  deployIntegration: false,
  dependencyScan: false,
  coverageGate: 'file-scoped' as const,
}

describe('hardening scores', () => {
  it('scores test depth on each side of the branch and commit-ratio boundaries', () => {
    expect(scoreTestDepth({ weightedBranchPercent: null, commitRatio: 1 }).score).toBeNull()
    expect(scoreTestDepth({ weightedBranchPercent: 24.9, commitRatio: 1 }).score).toBe(0)
    expect(scoreTestDepth({ weightedBranchPercent: 25, commitRatio: 1 }).score).toBe(1)
    expect(scoreTestDepth({ weightedBranchPercent: 49.9, commitRatio: 1 }).score).toBe(1)
    expect(scoreTestDepth({ weightedBranchPercent: 50, commitRatio: 0.69 }).score).toBe(2)
    expect(scoreTestDepth({ weightedBranchPercent: 50, commitRatio: null }).score).toBe(2)
    expect(scoreTestDepth({ weightedBranchPercent: 50, commitRatio: 0.7 }).score).toBe(3)
    expect(scoreTestDepth({ weightedBranchPercent: 90, commitRatio: 0.2 }).score).toBe(2)
  })

  it('scores denial gaps against guarded routes', () => {
    expect(scoreNegativePath({ guarded: 0, untested: 0 }).score).toBe(0)
    expect(scoreNegativePath({ guarded: 10, untested: 0 }).score).toBe(3)
    expect(scoreNegativePath({ guarded: 10, untested: 2 }).score).toBe(2)
    expect(scoreNegativePath({ guarded: 10, untested: 3 }).score).toBe(1)
    expect(scoreNegativePath({ guarded: 10, untested: 6 }).score).toBe(1)
    expect(scoreNegativePath({ guarded: 10, untested: 7 }).score).toBe(0)
  })

  it('requires browser end-to-end tests for the top integration score', () => {
    expect(scoreIntegration({ mysqlSuites: 0, browserE2e: false, smoke: false }).score).toBe(0)
    expect(scoreIntegration({ mysqlSuites: 0, browserE2e: false, smoke: true }).score).toBe(1)
    expect(scoreIntegration({ mysqlSuites: 5, browserE2e: false, smoke: true }).score).toBe(2)
    expect(scoreIntegration({ mysqlSuites: 4, browserE2e: true, smoke: true }).score).toBe(1)
    expect(scoreIntegration({ mysqlSuites: 5, browserE2e: true, smoke: true }).score).toBe(3)
  })

  it('keeps a file-scoped coverage gate below the top CI score', () => {
    expect(scoreCi({ ...ciStrong, prLint: false }).score).toBe(0)
    expect(
      scoreCi({ ...ciStrong, prIntegration: false, prMigrationLint: false, prTerraform: false })
        .score,
    ).toBe(1)
    expect(scoreCi(ciStrong).score).toBe(2)
    expect(
      scoreCi({
        ...ciStrong,
        deployIntegration: true,
        dependencyScan: true,
        coverageGate: 'repo-wide',
      }).score,
    ).toBe(3)
  })

  it('caps static guarantees when most charter rules are not automated', () => {
    expect(
      scoreStatic({
        strict: false,
        zodSchemaFiles: 40,
        migrationLintInCi: true,
        automated: 10,
        reviewable: 0,
        aspirational: 0,
      }).score,
    ).toBe(0)
    expect(
      scoreStatic({
        strict: true,
        zodSchemaFiles: 9,
        migrationLintInCi: true,
        automated: 10,
        reviewable: 0,
        aspirational: 0,
      }).score,
    ).toBe(1)
    expect(
      scoreStatic({
        strict: true,
        zodSchemaFiles: 10,
        migrationLintInCi: true,
        automated: 4,
        reviewable: 5,
        aspirational: 1,
      }).score,
    ).toBe(2)
    expect(
      scoreStatic({
        strict: true,
        zodSchemaFiles: 10,
        migrationLintInCi: true,
        automated: 5,
        reviewable: 5,
        aspirational: 0,
      }).score,
    ).toBe(3)
  })

  it('scores operations on alarm, backup, and edge-control boundaries', () => {
    const base = {
      alarms: 15,
      prodBackupRetentionDays: 35,
      prodDeletionProtection: true,
      versionedBuckets: 3,
      wafOrGuardDuty: false,
    }
    expect(scoreOperations({ ...base, alarms: 4 }).score).toBe(0)
    expect(
      scoreOperations({
        ...base,
        alarms: 5,
        prodBackupRetentionDays: 7,
        versionedBuckets: 1,
        prodDeletionProtection: false,
      }).score,
    ).toBe(1)
    expect(scoreOperations({ ...base, prodBackupRetentionDays: 34 }).score).toBe(1)
    expect(scoreOperations(base).score).toBe(2)
    expect(scoreOperations({ ...base, wafOrGuardDuty: true }).score).toBe(3)
    expect(scoreOperations({ ...base, prodBackupRetentionDays: null }).score).toBeNull()
  })

  it('bands the adjustment and lets each cap remove an uplift without erasing a discount', () => {
    expect(adjustmentPercent(39.9)).toBe(-10)
    expect(adjustmentPercent(40)).toBe(0)
    expect(adjustmentPercent(59.9)).toBe(0)
    expect(adjustmentPercent(60)).toBe(5)
    expect(adjustmentPercent(79.9)).toBe(5)
    expect(adjustmentPercent(80)).toBe(10)

    expect(capAdjustment(10, { openCriticalOrHigh: 1, phiOrIngestResidualHigh: false })).toEqual({
      percent: 0,
      notes: ['1 open Critical or High finding(s) cap the uplift at 0%'],
    })
    expect(
      capAdjustment(10, { openCriticalOrHigh: 0, phiOrIngestResidualHigh: true }).percent,
    ).toBe(0)
    expect(
      capAdjustment(-10, { openCriticalOrHigh: 2, phiOrIngestResidualHigh: true }).percent,
    ).toBe(-10)
    expect(capAdjustment(5, { openCriticalOrHigh: 0, phiOrIngestResidualHigh: false })).toEqual({
      percent: 5,
      notes: [],
    })
    expect(capToHighTierFloor(5.2, 5)).toBe(5)
    expect(capToHighTierFloor(4.5, 5)).toBe(4.5)
  })

  it('returns no composite until every dimension is scored', () => {
    expect(compositeScore([3, 3, 3, 3, 3, 3, 3, 3])).toBe(100)
    expect(compositeScore([3, 3, 3, 3, 3, null, 3, 3])).toBeNull()
    expect(() => compositeScore([1, 1, 1])).toThrow(/8 dimensions/)
  })
})

describe('residual risk', () => {
  it('rates a high-stakes gap High and the same gap on commodity code Med', () => {
    expect(
      residualRisk({ criticality: 'phi', branchPercent: 39.9, untestedGuardedRoutes: 0 }).rating,
    ).toBe('High')
    expect(
      residualRisk({ criticality: 'phi', branchPercent: 40, untestedGuardedRoutes: 0 }).rating,
    ).toBe('Low')
    expect(
      residualRisk({ criticality: 'ingest', branchPercent: null, untestedGuardedRoutes: 1 }).rating,
    ).toBe('High')
    expect(
      residualRisk({ criticality: 'ingest', branchPercent: null, untestedGuardedRoutes: 0 }).rating,
    ).toBe('Low')
    expect(
      residualRisk({ criticality: 'commodity', branchPercent: 10, untestedGuardedRoutes: 0 })
        .rating,
    ).toBe('Med')
    expect(
      residualRisk({ criticality: 'authz', branchPercent: 90, untestedGuardedRoutes: 1 }).rating,
    ).toBe('High')
    expect(
      residualRisk({ criticality: 'financial', branchPercent: 90, untestedGuardedRoutes: 0 })
        .rating,
    ).toBe('Low')
  })
})
