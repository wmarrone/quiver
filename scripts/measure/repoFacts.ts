import { readFile } from 'node:fs/promises'
import path from 'node:path'
import {
  assertsDenied,
  classifyCoverageGate,
  countTableRows,
  isGuardedRouteSource,
  parseFindingSeverities,
  parseOpsFacts,
  parseRuleTiers,
  parseWorkflow,
  quotedSourcePaths,
  untestedGuardedRoutes,
  type OpsFacts,
  type SeverityCounts,
  type TierCounts,
  type WorkflowFacts,
} from './signals.js'
import { walkFiles } from './walk.js'

export type RepoFacts = {
  guardedRoutes: string[]
  untestedGuardedRoutes: string[]
  testsAsserting403: string[]
  mysqlIntegrationFiles: string[]
  browserE2e: boolean
  smoke: boolean
  pr: WorkflowFacts
  deploy: WorkflowFacts
  release: WorkflowFacts
  coverageGate: 'none' | 'file-scoped' | 'repo-wide'
  gatedCoveragePaths: string[]
  strict: boolean
  zodSchemaFiles: number
  tiers: TierCounts
  findings: { file: string; counts: SeverityCounts }[]
  tradeoffRows: number | null
  exceptionRows: number | null
  ops: OpsFacts
  auditLogCalls: number
  rateLimitFiles: string[]
  contentSecurityPolicyDisabled: boolean
  leaseFiles: string[]
  quarantineFiles: string[]
  adrCount: number
}

const FINDING_LOGS = [
  'docs/dev/audit.md',
  'docs/dev/craftsmanship-audit.md',
  'docs/dev/audit-ui.md',
]

const GATE_SOURCES: { file: string; prefix: string }[] = [
  { file: 'apps/api/vitest.config.ts', prefix: 'apps/api/' },
  { file: 'apps/api/scripts/assistantCoverageFiles.ts', prefix: '' },
  { file: 'packages/types/vitest.config.ts', prefix: 'packages/types/' },
  { file: 'packages/core-ui/vitest.config.ts', prefix: 'packages/core-ui/' },
]

async function readOptional(repoRoot: string, relativePath: string): Promise<string | null> {
  try {
    return await readFile(path.join(repoRoot, relativePath), 'utf8')
  } catch {
    return null
  }
}

function prefixGatePath(gatePath: string, prefix: string): string {
  if (prefix.length === 0) return gatePath
  if (
    gatePath.startsWith(prefix) ||
    gatePath.startsWith('apps/') ||
    gatePath.startsWith('packages/')
  ) {
    return gatePath
  }
  return `${prefix}${gatePath}`
}

async function loadRoutes(repoRoot: string) {
  const routePaths = await walkFiles(
    repoRoot,
    (relative) =>
      relative.startsWith('apps/api/src/routes/') &&
      relative.endsWith('.ts') &&
      !relative.includes('/__tests__/') &&
      !relative.endsWith('.test.ts'),
  )
  const routes = []
  for (const routePath of routePaths) {
    routes.push({ path: routePath, source: await readFile(path.join(repoRoot, routePath), 'utf8') })
  }
  return routes
}

async function loadTests(repoRoot: string) {
  const testPaths = await walkFiles(
    repoRoot,
    (relative) => relative.endsWith('.test.ts') || relative.endsWith('.test.tsx'),
  )
  const tests = []
  const testsAsserting403: string[] = []
  for (const testPath of testPaths) {
    const source = await readFile(path.join(repoRoot, testPath), 'utf8')
    tests.push({ path: testPath, source })
    if (assertsDenied(source)) testsAsserting403.push(testPath)
  }
  return { tests, testsAsserting403 }
}

async function loadWorkflows(repoRoot: string) {
  const read = async (relativePath: string) => (await readOptional(repoRoot, relativePath)) ?? ''
  return {
    pr: parseWorkflow(await read('.github/workflows/ci-pr.yml')),
    deploy: parseWorkflow(await read('.github/workflows/deploy-test.yml')),
    release: parseWorkflow(await read('.github/workflows/release-prod.yml')),
  }
}

async function loadGates(repoRoot: string) {
  const gateSources: string[] = []
  const gated = new Set<string>()
  for (const gate of GATE_SOURCES) {
    const source = await readOptional(repoRoot, gate.file)
    if (source == null) continue
    gateSources.push(source)
    for (const gatePath of quotedSourcePaths(source)) {
      if (!gatePath.includes('/')) continue
      gated.add(prefixGatePath(gatePath, gate.prefix))
    }
  }
  return {
    coverageGate: classifyCoverageGate(gateSources),
    gatedCoveragePaths: [...gated].sort(),
  }
}

async function loadStandards(repoRoot: string) {
  const baseTsconfig = await readOptional(repoRoot, 'packages/tsconfig/base.json')
  const standards = (await readOptional(repoRoot, 'docs/dev/engineering-standards.md')) ?? ''
  const findings = []
  for (const file of FINDING_LOGS) {
    const markdown = await readOptional(repoRoot, file)
    if (markdown == null) continue
    findings.push({ file, counts: parseFindingSeverities(markdown) })
  }
  const zodSchemaFiles = (
    await walkFiles(
      repoRoot,
      (relative) => relative.startsWith('packages/types/src/schemas/') && relative.endsWith('.ts'),
    )
  ).length
  return {
    strict: baseTsconfig != null && /"strict"\s*:\s*true/.test(baseTsconfig),
    zodSchemaFiles,
    tiers: parseRuleTiers(standards),
    findings,
    tradeoffRows: countTableRows(standards, '### Accepted tradeoff register'),
    exceptionRows: countTableRows(standards, '### Exception register'),
  }
}

async function loadTerraform(repoRoot: string) {
  const terraformPaths = await walkFiles(
    repoRoot,
    (relative) => relative.startsWith('infra/') && relative.endsWith('.tf'),
  )
  const terraformFiles = []
  for (const terraformPath of terraformPaths) {
    terraformFiles.push({
      path: terraformPath,
      text: await readFile(path.join(repoRoot, terraformPath), 'utf8'),
    })
  }
  return terraformFiles
}

async function scanApi(repoRoot: string) {
  const apiSources = await walkFiles(
    repoRoot,
    (relative) =>
      relative.startsWith('apps/api/src/') &&
      relative.endsWith('.ts') &&
      !relative.includes('/__tests__/') &&
      !relative.endsWith('.test.ts'),
  )
  let auditLogCalls = 0
  const rateLimitFiles: string[] = []
  const leaseFiles: string[] = []
  const quarantineFiles: string[] = []
  for (const relative of apiSources) {
    const source = await readFile(path.join(repoRoot, relative), 'utf8')
    const calls = source.match(/audit\.log\(/g)
    if (calls != null) auditLogCalls += calls.length
    if (relative.includes('RateLimit')) rateLimitFiles.push(relative)
    if (/Lease|lease/.test(path.basename(relative))) leaseFiles.push(relative)
    const ingestPath =
      relative.includes('/services/cdr/') ||
      relative.includes('/services/noahEs/') ||
      relative.includes('/cdr/')
    if (ingestPath && /parked|kind_disagreement|byte_mismatch|retryOwned/.test(source)) {
      quarantineFiles.push(relative)
    }
  }
  const appSource = (await readOptional(repoRoot, 'apps/api/src/app.ts')) ?? ''
  const adrFiles = await walkFiles(
    repoRoot,
    (relative) => relative.startsWith('docs/adr/') && /^docs\/adr\/\d{4}-.+\.md$/.test(relative),
  )
  return {
    auditLogCalls,
    rateLimitFiles,
    leaseFiles,
    quarantineFiles,
    contentSecurityPolicyDisabled: /contentSecurityPolicy:\s*false/.test(appSource),
    adrCount: adrFiles.length,
  }
}

export async function collectRepoFacts(repoRoot: string): Promise<RepoFacts> {
  const routes = await loadRoutes(repoRoot)
  const tests = await loadTests(repoRoot)
  const workflows = await loadWorkflows(repoRoot)
  const gates = await loadGates(repoRoot)
  const standards = await loadStandards(repoRoot)
  const mysqlIntegrationFiles = await walkFiles(
    repoRoot,
    (relative) => relative.startsWith('tests/integration/') && relative.endsWith('.test.ts'),
  )
  const e2eCandidates = await walkFiles(
    repoRoot,
    (relative) =>
      /^(playwright|cypress)\.config\.[a-z]+$/.test(relative) ||
      relative.includes('/playwright.config.') ||
      relative.includes('/cypress.config.'),
  )
  return {
    guardedRoutes: routes
      .filter((route) => isGuardedRouteSource(route.source))
      .map((route) => route.path),
    untestedGuardedRoutes: untestedGuardedRoutes(routes, tests.tests),
    testsAsserting403: tests.testsAsserting403,
    mysqlIntegrationFiles,
    browserE2e: e2eCandidates.length > 0,
    smoke: (await readOptional(repoRoot, 'scripts/smoke.ts')) != null,
    ...workflows,
    ...gates,
    ...standards,
    ops: parseOpsFacts(await loadTerraform(repoRoot)),
    ...(await scanApi(repoRoot)),
  }
}
