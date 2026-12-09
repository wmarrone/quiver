import { describe, expect, it } from 'vitest'
import { coverageFromHits, rollupCoverage } from '../coverage.js'
import { buildSubsystemRows } from '../matrix.js'
import { matchSubsystem } from '../subsystems.js'

describe('subsystem matrix', () => {
  it('assigns the longest prefix and rates an ingest gap High', () => {
    expect(matchSubsystem('apps/api/src/services/cdr/sunoFeed/import.ts')?.id).toBe('suno-file')
    expect(matchSubsystem('apps/api/src/services/cdr/visit.ts')?.id).toBe('cdr-core')
    expect(matchSubsystem('apps/api/src/cdr/adapters/suno/patient.ts')?.id).toBe('suno-http-noah')
    expect(matchSubsystem('apps/api/src/controllers/marketingSupportListController.ts')?.id).toBe(
      'web',
    )
    expect(matchSubsystem('apps/api/src/services/orgs/graph.ts')?.id).toBe('auth')
    expect(matchSubsystem('apps/api/src/services/archimedes/plan.ts')?.id).toBe('vcp')
    expect(matchSubsystem('apps/api/src/routes/archimedes.ts')?.id).toBe('vcp')
    expect(matchSubsystem('apps/api/src/controllers/cdrInboundDropController.ts')?.id).toBe(
      'suno-file',
    )
    expect(matchSubsystem('apps/api/src/controllers/cdrPatientController.ts')?.id).toBe('cdr-core')

    const coverage = rollupCoverage(
      coverageFromHits('apps/api/src/services/cdr/sunoFeed/import.ts', [1], [[0, 0]]),
    )
    const rows = buildSubsystemRows({
      files: [
        { path: 'apps/api/src/services/cdr/sunoFeed/import.ts', lines: 40, test: false },
        {
          path: 'apps/api/src/services/cdr/sunoFeed/__tests__/import.test.ts',
          lines: 10,
          test: true,
        },
      ],
      terraformLines: 100,
      coverage,
      untestedGuardedRoutes: [],
      denialTestPaths: [],
      integrationFiles: [],
      gatedCoveragePaths: [],
      alarmNames: ['suno_split_failures', 'alb_5xx'],
    })
    const feed = rows.find((row) => row.id === 'suno-file')
    const infra = rows.find((row) => row.id === 'hipaa-infra')
    expect(feed?.productionLines).toBe(40)
    expect(feed?.testFiles).toBe(1)
    expect(feed?.branchesPercent).toBe(0)
    expect(feed?.residual.rating).toBe('High')
    expect(feed?.alarms).toEqual(['suno_split_failures'])
    expect(infra?.productionLines).toBe(100)
    expect(infra?.alarms).toEqual(['alb_5xx'])
  })
})
