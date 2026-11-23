export type Criticality = 'phi' | 'ingest' | 'authz' | 'financial' | 'commodity'

export type SubsystemDef = {
  id: string
  /** WBS row label in CODEBASE_VALUATION.md. */
  wbs: string
  criticality: Criticality
  /**
   * Repo-relative prefixes. A file maps to the longest matching prefix
   * across every subsystem, so `sunoFeed/` wins over `services/cdr/`.
   */
  prefixes: string[]
  /** Substrings matched against `aws_cloudwatch_metric_alarm` resource names. */
  alarmHints: string[]
  /** MySQL suites under `tests/integration/<dir>/` that exercise this subsystem. */
  integrationDirs: string[]
}

export const SUBSYSTEMS: SubsystemDef[] = [
  {
    id: 'hipaa-infra',
    wbs: 'HIPAA AWS infra',
    criticality: 'phi',
    prefixes: ['infra/'],
    alarmHints: ['alb_', 'target_5xx', 'target_unhealthy', 'ecs_', 'aurora_', 'work_queue'],
    integrationDirs: [],
  },
  {
    id: 'auth',
    wbs: 'Multi-tenant auth + org graph + feature catalog',
    criticality: 'authz',
    prefixes: [
      'apps/api/src/services/authz/',
      'apps/api/src/services/auth/',
      'apps/api/src/services/featureAccess/',
      'apps/api/src/services/session/',
      'apps/api/src/middleware/',
      'apps/api/src/routes/auth.ts',
      'apps/api/src/routes/authDomains.ts',
      'apps/api/src/routes/orgs.ts',
      'apps/api/src/routes/orgRelationships.ts',
      'apps/api/src/routes/orgProfile.ts',
      'apps/api/src/routes/users.ts',
      'apps/api/src/routes/operatingUnits.ts',
      'apps/api/src/routes/me.ts',
      'apps/api/src/routes/opsScope.ts',
      'apps/api/src/routes/externalCredentials.ts',
      'apps/api/src/routes/operatorDocs.ts',
      'apps/api/src/services/orgs/',
      'apps/api/src/services/users/',
      'apps/api/src/services/authDomains/',
      'apps/api/src/services/authDomainSync/',
      'apps/api/src/services/orgNetwork/',
      'apps/api/src/services/orgRelationships/',
      'apps/api/src/services/cognito/',
      'apps/api/src/services/platformSettings/',
      'apps/api/src/services/externalCredentials/',
      'apps/api/src/controllers/org',
      'apps/api/src/controllers/user',
      'apps/api/src/controllers/authDomain',
      'apps/api/src/controllers/meController.ts',
      'apps/api/src/controllers/opsScopeController.ts',
      'apps/api/src/controllers/operatingUnitController.ts',
      'apps/api/src/controllers/impersonationController.ts',
      'apps/api/src/controllers/featureAccessInternalController.ts',
      'apps/api/src/controllers/platformSettingsInternalController.ts',
      'apps/api/src/controllers/externalCredential',
      'apps/api/src/controllers/operatorDocs',
    ],
    alarmHints: ['assistant_cognito'],
    integrationDirs: ['auth', 'auth-domains', 'cross-org', 'admin', 'assistant'],
  },
  {
    id: 'suno-file',
    wbs: 'Suno file feed + SFTP + Sage republish',
    criticality: 'ingest',
    prefixes: [
      'apps/api/src/services/cdr/sunoFeed/',
      'apps/api/src/services/cdr/sunoSplit/',
      'apps/api/src/services/cdr/sagePublish/',
      'apps/api/src/controllers/sageExport',
      'apps/api/src/controllers/cdrInboundDrop',
    ],
    alarmHints: ['suno_', 'sage_'],
    integrationDirs: [],
  },
  {
    id: 'suno-http-noah',
    wbs: 'Suno HTTP adapter + NOAH clinical decode',
    criticality: 'ingest',
    prefixes: [
      'apps/api/src/cdr/',
      'apps/api/src/services/noahEs/',
      'apps/api/src/routes/noahEsWebhook.ts',
      'apps/api/src/controllers/noahEs',
    ],
    alarmHints: ['noah_es', 'cdr_harvest'],
    integrationDirs: ['noah-es'],
  },
  {
    id: 'cdr-core',
    wbs: 'CDR core',
    criticality: 'phi',
    prefixes: [
      'apps/api/src/services/cdr/',
      'apps/api/src/routes/cdr.ts',
      'apps/api/src/controllers/cdr',
      'apps/api/src/entities/Cdr',
    ],
    alarmHints: [],
    integrationDirs: [],
  },
  {
    id: 'vcp',
    wbs: 'VCP analytics + planner',
    criticality: 'financial',
    prefixes: [
      'apps/api/src/services/vcp/',
      'apps/api/src/services/archimedes/',
      'apps/api/src/routes/vcp.ts',
      'apps/api/src/routes/archimedes.ts',
      'apps/api/src/controllers/vcp',
      'apps/api/src/controllers/archimedes',
    ],
    alarmHints: [],
    integrationDirs: ['vcp'],
  },
  {
    id: 'bullseye-asi',
    wbs: 'Bullseye REM + Arrow Speech Index',
    criticality: 'phi',
    prefixes: [
      'apps/api/src/services/bullseye/',
      'apps/api/src/services/arrowSpeechIndex/',
      'apps/api/src/routes/bullseye.ts',
      'apps/api/src/routes/arrowSpeechIndex.ts',
      'apps/api/src/controllers/bullseye',
      'apps/api/src/controllers/arrowSpeechIndex',
    ],
    alarmHints: [],
    integrationDirs: ['bullseye'],
  },
  {
    id: 'iwms',
    wbs: 'IWMS / facilities ops',
    criticality: 'commodity',
    prefixes: [
      'apps/api/src/services/operational/',
      'apps/api/src/services/locations/',
      'apps/api/src/services/documents/',
      'apps/api/src/services/rpt/',
      'apps/api/src/routes/locations.ts',
      'apps/api/src/routes/locationTags.ts',
      'apps/api/src/routes/equipment.ts',
      'apps/api/src/routes/vendors.ts',
      'apps/api/src/routes/vendorContracts.ts',
      'apps/api/src/routes/contacts.ts',
      'apps/api/src/routes/documents.ts',
      'apps/api/src/routes/opsLicenses.ts',
      'apps/api/src/routes/operationalImport.ts',
      'apps/api/src/routes/rpt.ts',
      'apps/api/src/controllers/document',
      'apps/api/src/controllers/location',
      'apps/api/src/controllers/vendor',
      'apps/api/src/controllers/equipment',
      'apps/api/src/controllers/opsLicense',
      'apps/api/src/controllers/contact',
      'apps/api/src/controllers/operationalImport',
      'apps/api/src/controllers/rpt',
    ],
    alarmHints: [],
    integrationDirs: [],
  },
  {
    id: 'guest',
    wbs: 'Guest plane + questionnaires',
    criticality: 'phi',
    prefixes: [
      'apps/api/src/routes/guest.ts',
      'apps/api/src/routes/questionnaires.ts',
      'apps/api/src/services/questionnaires/',
      'apps/api/src/services/guest/',
      'apps/care/',
      'apps/apex/',
    ],
    alarmHints: [],
    integrationDirs: [],
  },
  {
    id: 'web',
    wbs: 'Web app',
    criticality: 'phi',
    prefixes: [
      'apps/web/src/',
      'apps/api/src/routes/financialDashboard.ts',
      'apps/api/src/services/financial/',
      'apps/api/src/routes/marketing.ts',
      'apps/api/src/services/marketing/',
      'apps/api/src/routes/workflows.ts',
      'apps/api/src/services/workflows/',
      'apps/api/src/controllers/financial',
      'apps/api/src/controllers/marketing',
      'apps/api/src/controllers/workflows',
    ],
    alarmHints: [],
    integrationDirs: [],
  },
  {
    id: 'shared',
    wbs: 'Shared packages',
    criticality: 'commodity',
    prefixes: [
      'packages/types/',
      'packages/api-client/',
      'packages/core-ui/',
      'packages/cognito-email-otp-lambda/',
      'packages/email-branding/',
    ],
    alarmHints: [],
    integrationDirs: [],
  },
]

export function matchSubsystem(
  filePath: string,
  subsystems: SubsystemDef[] = SUBSYSTEMS,
): SubsystemDef | null {
  const normalized = filePath.split('\\').join('/')
  let best: { subsystem: SubsystemDef; length: number } | null = null
  for (const subsystem of subsystems) {
    for (const prefix of subsystem.prefixes) {
      const matches = normalized.includes(prefix)
      if (!matches) continue
      if (best == null || prefix.length > best.length) {
        best = { subsystem, length: prefix.length }
      }
    }
  }
  return best?.subsystem ?? null
}

/** Attribute a test file by path prefix, then by a route/module basename of length >= 4. */
export function matchTestSubsystem(
  filePath: string,
  subsystems: SubsystemDef[] = SUBSYSTEMS,
): SubsystemDef | null {
  const direct = matchSubsystem(filePath, subsystems)
  if (direct != null) return direct
  let best: { subsystem: SubsystemDef; length: number } | null = null
  for (const subsystem of subsystems) {
    for (const prefix of subsystem.prefixes) {
      const base =
        prefix
          .split('/')
          .pop()
          ?.replace(/\.tsx?$/, '') ?? ''
      if (base.length < 4) continue
      if (!filePath.includes(base)) continue
      if (best == null || base.length > best.length) best = { subsystem, length: base.length }
    }
  }
  return best?.subsystem ?? null
}

export function matchAlarm(
  alarmName: string,
  subsystems: SubsystemDef[] = SUBSYSTEMS,
): SubsystemDef | null {
  let best: { subsystem: SubsystemDef; length: number } | null = null
  for (const subsystem of subsystems) {
    for (const hint of subsystem.alarmHints) {
      if (!alarmName.includes(hint)) continue
      if (best == null || hint.length > best.length) {
        best = { subsystem, length: hint.length }
      }
    }
  }
  return best?.subsystem ?? null
}

const HIGH_STAKES: ReadonlySet<Criticality> = new Set(['phi', 'ingest', 'authz', 'financial'])

export type ResidualRating = 'Low' | 'Med' | 'High'

/**
 * Branch coverage is "low" below this percent. Unmeasured coverage is not treated as low.
 * A guarded route with no 403 denial test is always a gap.
 */
export const LOW_BRANCH_PERCENT = 40

export function residualRisk(input: {
  criticality: Criticality
  branchPercent: number | null
  untestedGuardedRoutes: number
}): { rating: ResidualRating; reason: string } {
  const lowCoverage = input.branchPercent != null && input.branchPercent < LOW_BRANCH_PERCENT
  const denialGap = input.untestedGuardedRoutes > 0
  if (!lowCoverage && !denialGap) {
    const coverageNote =
      input.branchPercent == null
        ? 'branch coverage not measured'
        : `branch coverage ${input.branchPercent.toFixed(1)}%`
    return { rating: 'Low', reason: `${coverageNote}; no guarded route lacks a 403 denial test` }
  }
  const gaps: string[] = []
  if (lowCoverage && input.branchPercent != null) {
    gaps.push(`branch coverage ${input.branchPercent.toFixed(1)}% is below ${LOW_BRANCH_PERCENT}%`)
  }
  if (denialGap) {
    const noun =
      input.untestedGuardedRoutes === 1 ? 'guarded route module has' : 'guarded route modules have'
    gaps.push(`${input.untestedGuardedRoutes} ${noun} no 403 denial test`)
  }
  const rating: ResidualRating = HIGH_STAKES.has(input.criticality) ? 'High' : 'Med'
  return { rating, reason: gaps.join('; ') }
}
