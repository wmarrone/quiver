import { describe, expect, it } from 'vitest'
import {
  classifyCoverageGate,
  countTableRows,
  parseAuditJson,
  parseFindingSeverities,
  parseOpsFacts,
  parseRuleTiers,
  parseWorkflow,
  untestedGuardedRoutes,
} from '../signals.js'

const FINDINGS = `
## Findings

| Critical | 9 |

### AUDIT-1

- **Severity:** High
- **Severity:** Medium (was High; the middleware is now mounted)
- **Severity:** Informational
`

describe('signal parsers', () => {
  it('counts current severities and ignores summary tables and historical wording', () => {
    expect(parseFindingSeverities(FINDINGS)).toEqual({
      critical: 0,
      high: 1,
      medium: 1,
      low: 0,
      informational: 1,
    })
  })

  it('counts charter tiers', () => {
    const markdown =
      '_Tier:_ Automated\n_Tier:_ Reviewable\n_Tier:_ Aspirational\n_Tier:_ Automated\n'
    expect(parseRuleTiers(markdown)).toEqual({ automated: 2, reviewable: 1, aspirational: 1 })
  })

  it('counts body rows of a named table', () => {
    const markdown = `
### Accepted tradeoff register

| Decision | Why |
| --- | --- |
| One | a |
| Two | b |

### Next
| Extra | row |
`
    expect(countTableRows(markdown, '### Accepted tradeoff register')).toBe(2)
    expect(countTableRows(markdown, '### Missing')).toBeNull()
  })

  it('does not treat pnpm test:integration as the unit-test command', () => {
    const yaml = `
jobs:
  validate:
    steps:
      - run: pnpm lint
      - run: pnpm typecheck
      - run: pnpm test
  integration:
    steps:
      - run: pnpm test:integration
`
    const facts = parseWorkflow(yaml)
    expect(facts.jobs).toEqual(['validate', 'integration'])
    expect(facts.commands).toContain('pnpm test')
    expect(facts.commands).toContain('pnpm test:integration')
    expect(facts.commands).not.toContain('pnpm audit')
  })

  it('names a controller test and ignores a directory that only shares the basename', () => {
    const routes = [
      { path: 'apps/api/src/routes/arrowSpeechIndex.ts', source: 'requirePhiAccess()' },
      { path: 'apps/api/src/routes/cdr.ts', source: 'requireFeature(db, key)' },
      { path: 'apps/api/src/routes/rpt.ts', source: 'requireFeature(db, key)' },
    ]
    const tests = [
      {
        path: 'apps/api/src/controllers/__tests__/arrowSpeechIndexController.test.ts',
        source: 'expect(res.status).toBe(403)',
      },
      {
        path: 'apps/api/src/cdr/__tests__/adapter.test.ts',
        source: "import '../../cdr/adapters/suno'\nexpect(status).toBe(403)",
      },
      {
        path: 'apps/api/src/__tests__/routes/rptSetupSuggestions.denial.test.ts',
        source: "import '../../services/rpt/setup'\nexpect(res.status).toBe(403)",
      },
      {
        path: 'apps/api/src/routes/__tests__/cdrGuards.test.ts',
        source: "readFileSync('../cdr.ts', 'utf8')\nexpect(res.status).toBe(403)",
      },
    ]
    expect(untestedGuardedRoutes(routes, tests)).toEqual(['apps/api/src/routes/rpt.ts'])
  })

  it('lists a guarded route only when no test both names it and asserts 403', () => {
    const routes = [
      { path: 'apps/api/src/routes/financialDashboard.ts', source: 'requireFeature(db, key)' },
      { path: 'apps/api/src/routes/health.ts', source: 'r.get("/healthz")' },
      { path: 'apps/api/src/routes/widgets.ts', source: 'requireOperator(db)' },
    ]
    const tests = [
      {
        path: 'apps/api/src/__tests__/routes/financialDashboard.denial.test.ts',
        source: "import '../../routes/financialDashboard.ts'\nexpect(res.status).toBe(403)",
      },
      {
        path: 'apps/api/src/routes/__tests__/widgetsMount.test.ts',
        source: "readFileSync('widgets.ts')",
      },
    ]
    expect(untestedGuardedRoutes(routes, tests)).toEqual(['apps/api/src/routes/widgets.ts'])
  })

  it('reads advisory totals from pnpm audit metadata', () => {
    const text = JSON.stringify({
      metadata: { vulnerabilities: { info: 1, low: 2, moderate: 3, high: 4, critical: 5 } },
    })
    expect(parseAuditJson(text)).toEqual({ info: 1, low: 2, moderate: 3, high: 4, critical: 5 })
    expect(parseAuditJson('not json')).toBeNull()
  })

  it('reads prod backup retention without taking the test environment value', () => {
    const facts = parseOpsFacts([
      {
        path: 'infra/envs/test/aurora.tf',
        text: 'backup_retention_period = 7\ndeletion_protection = false\n',
      },
      {
        path: 'infra/envs/prod/aurora.tf',
        text: 'backup_retention_period = 35\ndeletion_protection = true\n',
      },
      {
        path: 'infra/modules/observability/alarms.tf',
        text: 'resource "aws_cloudwatch_metric_alarm" "alb_5xx" {}\nresource "aws_s3_bucket_versioning" "logs" {}',
      },
    ])
    expect(facts.prodBackupRetentionDays).toBe(35)
    expect(facts.prodAuroraDeletionProtection).toBe(true)
    expect(facts.alarms).toEqual(['alb_5xx'])
    expect(facts.versionedBuckets).toBe(1)
    expect(facts.guardDutyInEnvs).toBe(false)
  })

  it('classifies a listed-file threshold as file-scoped', () => {
    expect(
      classifyCoverageGate([
        'include: ["src/http/contentDisposition.ts"]\nthresholds: { lines: 90 }',
      ]),
    ).toBe('file-scoped')
    expect(classifyCoverageGate(['include: ["src/**"]\nthresholds: { lines: 40 }'])).toBe(
      'repo-wide',
    )
    expect(classifyCoverageGate(['include: ["src/**"]'])).toBe('none')
  })
})
