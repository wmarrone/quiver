export type SeverityCounts = {
  critical: number
  high: number
  medium: number
  low: number
  informational: number
}

const SEVERITY_LINE = /^- \*\*Severity:\*\*\s+(Critical|High|Medium|Low|Informational)\b/gim

export function parseFindingSeverities(markdown: string): SeverityCounts {
  const counts: SeverityCounts = { critical: 0, high: 0, medium: 0, low: 0, informational: 0 }
  for (const match of markdown.matchAll(SEVERITY_LINE)) {
    const severity = (match[1] ?? '').toLowerCase()
    if (severity === 'critical') counts.critical += 1
    else if (severity === 'high') counts.high += 1
    else if (severity === 'medium') counts.medium += 1
    else if (severity === 'low') counts.low += 1
    else if (severity === 'informational') counts.informational += 1
  }
  return counts
}

export type TierCounts = { automated: number; reviewable: number; aspirational: number }

export function parseRuleTiers(markdown: string): TierCounts {
  const counts: TierCounts = { automated: 0, reviewable: 0, aspirational: 0 }
  for (const match of markdown.matchAll(/_Tier:_\s*(Automated|Reviewable|Aspirational)/g)) {
    const tier = (match[1] ?? '').toLowerCase()
    if (tier === 'automated') counts.automated += 1
    else if (tier === 'reviewable') counts.reviewable += 1
    else if (tier === 'aspirational') counts.aspirational += 1
  }
  return counts
}

/** Data rows of the first markdown table after `heading`. Returns null when the heading is absent. */
export function countTableRows(markdown: string, heading: string): number | null {
  const start = markdown.indexOf(heading)
  if (start < 0) return null
  const after = markdown.slice(start + heading.length)
  const nextHeading = after.search(/\n#{1,4} /)
  const section = nextHeading === -1 ? after : after.slice(0, nextHeading)
  const lines = section.split('\n').filter((line) => line.startsWith('|'))
  const body = lines.filter((line) => !/^\|[\s|:-]+\|$/.test(line))
  if (body.length === 0) return 0
  return body.length - 1
}

export type WorkflowFacts = {
  jobs: string[]
  commands: string[]
}

export function parseWorkflow(yaml: string): WorkflowFacts {
  const jobs: string[] = []
  const jobsAt = yaml.indexOf('\njobs:')
  const body = jobsAt === -1 ? yaml : yaml.slice(jobsAt)
  for (const match of body.matchAll(/^ {2}([a-z][a-z0-9-]*):\s*$/gm)) {
    const name = match[1]
    if (name != null && name !== 'jobs') jobs.push(name)
  }
  const patterns: { id: string; re: RegExp }[] = [
    { id: 'pnpm lint', re: /pnpm lint(?![\w-])/ },
    { id: 'pnpm typecheck', re: /pnpm typecheck(?![\w-])/ },
    { id: 'pnpm test:integration', re: /pnpm test:integration(?![\w-])/ },
    { id: 'pnpm test:smoke', re: /pnpm test:smoke(?![\w-])/ },
    { id: 'pnpm test:scripts', re: /pnpm test:scripts(?![\w-])/ },
    { id: 'pnpm test', re: /pnpm test(?![\w:-])/ },
    { id: 'pnpm migration:lint', re: /pnpm migration:lint(?![\w-])/ },
    { id: 'pnpm audit', re: /pnpm audit(?![\w-])/ },
    { id: 'terraform validate', re: /terraform validate(?![\w-])/ },
    { id: 'codeql', re: /\bcodeql\b/i },
    { id: 'gitleaks', re: /\bgitleaks\b/i },
    { id: 'trivy', re: /\btrivy\b/i },
  ]
  const commands = patterns.filter((pattern) => pattern.re.test(body)).map((pattern) => pattern.id)
  if (
    /pnpm --filter \S+ test(?![:\w])/.test(body) ||
    /pnpm exec turbo run test(?![:\w])/.test(body)
  ) {
    if (!commands.includes('pnpm test')) commands.push('pnpm test')
  }
  if (
    /pnpm --filter \S+ test:integration(?![\w-])/.test(body) ||
    /pnpm exec vitest run --config vitest\.integration\.config\.ts/.test(body)
  ) {
    if (!commands.includes('pnpm test:integration')) commands.push('pnpm test:integration')
  }
  return { jobs, commands }
}

export type CoverageGate = 'none' | 'file-scoped' | 'repo-wide'

/** A repo-wide gate is a threshold on `src/**`. A listed-file include with a threshold is file-scoped. */
export function classifyCoverageGate(configSources: string[]): CoverageGate {
  const withThreshold = configSources.filter((source) => /thresholds\s*:/.test(source))
  if (withThreshold.length === 0) return 'none'
  const repoWide = withThreshold.some((source) => /include:\s*\[\s*['"]src\/\*\*['"]/.test(source))
  return repoWide ? 'repo-wide' : 'file-scoped'
}

const GUARD_CALL = /\b(requireFeature|requireAnyFeature|requireOperator|requirePhiAccess)\s*\(/

export function isGuardedRouteSource(source: string): boolean {
  return GUARD_CALL.test(source)
}

/**
 * A test names a route module when it refers to that file or to its controller.
 * A directory that happens to share the basename (`src/cdr/`, `services/rpt/`) does not.
 * `arrowSpeechIndexController` does name `arrowSpeechIndex`.
 */
export function testNamesModule(testPath: string, testSource: string, moduleBase: string): boolean {
  const escaped = moduleBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const fileRef = new RegExp(`(?:^|[/'"\`])${escaped}\\.tsx?(?:$|[/'"\`])`)
  const routeRef = new RegExp(`routes/${escaped}(?:$|[./'"\`])`)
  const haystack = `${testPath}\n${testSource}`
  if (fileRef.test(haystack) || routeRef.test(haystack)) return true
  if (haystack.includes(`${moduleBase}Controller`)) return true
  return testPath.includes(`/${moduleBase}.`)
}

export function assertsDenied(source: string): boolean {
  return /\b403\b/.test(source)
}

export type RouteModule = { path: string; source: string }
export type TestModule = { path: string; source: string }

/**
 * Guarded route files with no test that both names the module and asserts HTTP 403.
 * Naming means the test refers to the route file (`routes/cdr.ts`) or to its controller
 * (`arrowSpeechIndexController`). A shared directory name is not a reference.
 */
export function untestedGuardedRoutes(routes: RouteModule[], tests: TestModule[]): string[] {
  const untested: string[] = []
  for (const route of routes) {
    if (!isGuardedRouteSource(route.source)) continue
    const base =
      route.path
        .split('/')
        .pop()
        ?.replace(/\.tsx?$/, '') ?? ''
    if (base.length === 0) continue
    const covered = tests.some(
      (test) => testNamesModule(test.path, test.source, base) && assertsDenied(test.source),
    )
    if (!covered) untested.push(route.path)
  }
  return untested
}

export type AuditCounts = {
  critical: number
  high: number
  moderate: number
  low: number
  info: number
}

export function parseAuditJson(text: string): AuditCounts | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch {
    return null
  }
  if (parsed == null || typeof parsed !== 'object') return null
  const record = parsed as Record<string, unknown>
  const metadata = record.metadata
  if (metadata != null && typeof metadata === 'object') {
    const vulnerabilities = (metadata as Record<string, unknown>).vulnerabilities
    if (vulnerabilities != null && typeof vulnerabilities === 'object') {
      const counts = vulnerabilities as Record<string, unknown>
      return {
        critical: numberField(counts.critical),
        high: numberField(counts.high),
        moderate: numberField(counts.moderate),
        low: numberField(counts.low),
        info: numberField(counts.info),
      }
    }
  }
  const advisories = record.advisories
  if (advisories != null && typeof advisories === 'object') {
    const counts: AuditCounts = { critical: 0, high: 0, moderate: 0, low: 0, info: 0 }
    for (const advisory of Object.values(advisories as Record<string, unknown>)) {
      if (advisory == null || typeof advisory !== 'object') continue
      const severity = String((advisory as Record<string, unknown>).severity ?? '').toLowerCase()
      if (severity === 'critical') counts.critical += 1
      else if (severity === 'high') counts.high += 1
      else if (severity === 'moderate' || severity === 'medium') counts.moderate += 1
      else if (severity === 'low') counts.low += 1
      else if (severity === 'info' || severity === 'informational') counts.info += 1
    }
    return counts
  }
  return null
}

function numberField(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

export function alarmResourceNames(terraform: string): string[] {
  const names: string[] = []
  for (const match of terraform.matchAll(/resource\s+"aws_cloudwatch_metric_alarm"\s+"([^"]+)"/g)) {
    if (match[1] != null) names.push(match[1])
  }
  return names
}

export type OpsFacts = {
  alarms: string[]
  prodBackupRetentionDays: number | null
  prodAuroraDeletionProtection: boolean
  versionedBuckets: number
  wafResources: number
  guardDutyInEnvs: boolean
}

export function parseOpsFacts(files: { path: string; text: string }[]): OpsFacts {
  const alarms: string[] = []
  let prodBackupRetentionDays: number | null = null
  let prodAuroraDeletionProtection = false
  let versionedBuckets = 0
  let wafResources = 0
  let guardDutyInEnvs = false

  for (const file of files) {
    alarms.push(...alarmResourceNames(file.text))
    versionedBuckets += [...file.text.matchAll(/resource\s+"aws_s3_bucket_versioning"/g)].length
    wafResources += [...file.text.matchAll(/resource\s+"aws_wafv2_/g)].length
    const inProd = file.path.startsWith('infra/envs/prod/')
    if (inProd) {
      const backup = /backup_retention_period\s*=\s*(\d+)/.exec(file.text)
      if (backup?.[1] != null) {
        const days = Number(backup[1])
        if (prodBackupRetentionDays == null || days > prodBackupRetentionDays)
          prodBackupRetentionDays = days
      }
      if (file.path.endsWith('/aurora.tf') && /deletion_protection\s*=\s*true/.test(file.text)) {
        prodAuroraDeletionProtection = true
      }
    }
    if (file.path.startsWith('infra/envs/') && file.text.includes('guardduty')) {
      guardDutyInEnvs = true
    }
  }

  return {
    alarms,
    prodBackupRetentionDays,
    prodAuroraDeletionProtection,
    versionedBuckets,
    wafResources,
    guardDutyInEnvs,
  }
}

/** Quoted `.ts` / `.tsx` paths. Used to count file-scoped coverage gates. */
export function quotedSourcePaths(source: string): string[] {
  const paths: string[] = []
  for (const match of source.matchAll(/['"]([^'"]+\.tsx?)['"]/g)) {
    if (match[1] != null) paths.push(match[1])
  }
  return paths
}
