import { readFileSync } from 'node:fs'
import { glob } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { INTEGRATION_EXCLUSIONS, type IntegrationExclusion } from './integrationExclusions'

const LICENSED_PACK = /\.(xml|bin|nhax|nha)$/i
const IMPORT_SPECIFIER = /(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\sfrom\s*)?['"]([^'"]+)['"]/g
const DYNAMIC_IMPORT = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g

export type IncludeRoot = {
  cwd: string
  include: readonly string[]
}

type VitestConfigModule = {
  default: {
    root?: string
    test?: {
      root?: string
      include?: string[]
    }
  }
}

/** Paths the content check never classifies. Sanitize keeps its own suite. */
export function isSkippedScanPath(file: string): boolean {
  const posix = file.replace(/\\/g, '/')
  if (posix.split('/').includes('node_modules')) return true
  return posix === 'infra/ops/sanitize' || posix.startsWith('infra/ops/sanitize/')
}

/**
 * Licensed HIMSA packs and the himsa13 records tree are never opened.
 * A vitest include that matches one fails the check instead of parsing it.
 */
export function isForbiddenSource(file: string): boolean {
  const posix = file.replace(/\\/g, '/')
  if (LICENSED_PACK.test(posix)) return true
  return posix.split('/').includes('himsa13') && posix.includes('/records/')
}

export function databaseGateSignals(file: string, text: string): string[] {
  const signals: string[] = []
  if (text.includes('QUIVER_INTEGRATION_DB')) signals.push('integration-flag')
  if (/\bintegrationDbGuard\b/.test(text)) signals.push('helper-guard')
  if (/\bisIntegrationDbEnabled\b/.test(text)) signals.push('helper-enabled-fn')
  if (/\bdescribeDb\b/.test(text)) signals.push('helper-describe')
  if (/\bintegrationEnabled\b/.test(text)) signals.push('helper-enabled-const')
  if (text.includes('AppDataSource.initialize(')) signals.push('initialize')
  if (text.includes('runMigrations(')) signals.push('run-migrations')
  if (/new\s+DataSource\s*\(/.test(text)) signals.push('construct-data-source')
  if (importsDataSource(text) && usesDataSourceApi(text)) signals.push('data-source-usage')
  if (importsTestsIntegration(file, text)) signals.push('tests-integration-import')
  return signals
}

export function isDatabaseGated(file: string, text: string): boolean {
  return databaseGateSignals(file, text).length > 0
}

export function integrationIncludeViolations(input: {
  scannedFiles: readonly string[]
  gatedFiles: readonly string[]
  ciSelected: readonly string[]
  exclusions: readonly IntegrationExclusion[]
}): string[] {
  const violations: string[] = []
  const scanned = new Set(input.scannedFiles)
  const selected = new Set(input.ciSelected)
  const excluded = new Set<string>()
  for (const exclusion of input.exclusions) {
    if (exclusion.file.length === 0 || exclusion.reason.trim().length === 0) {
      violations.push(`exclusion is missing a file or a reason: ${exclusion.file}`)
    }
    if (excluded.has(exclusion.file)) {
      violations.push(`exclusion appears twice: ${exclusion.file}`)
    }
    excluded.add(exclusion.file)
    if (!scanned.has(exclusion.file)) {
      violations.push(`exclusion does not match a scanned file: ${exclusion.file}`)
    }
    if (selected.has(exclusion.file)) {
      violations.push(`file is selected and excluded: ${exclusion.file}`)
    }
  }
  for (const file of input.gatedFiles) {
    if (!selected.has(file) && !excluded.has(file)) {
      violations.push(`database-gated file is neither selected nor excluded: ${file}`)
    }
  }
  return violations.sort()
}

export async function filesMatchingGlobs(
  repoRoot: string,
  groups: readonly IncludeRoot[],
): Promise<string[]> {
  const found = new Set<string>()
  for (const group of groups) {
    for (const pattern of group.include) {
      for await (const match of glob(pattern, { cwd: group.cwd, withFileTypes: false })) {
        const rel = repoRelative(repoRoot, path.resolve(group.cwd, match))
        if (isSkippedScanPath(rel)) continue
        found.add(rel)
      }
    }
  }
  return [...found].sort()
}

export function readScanTexts(
  files: readonly string[],
  read: (file: string) => string,
): { texts: { file: string; text: string }[]; violations: string[] } {
  const texts: { file: string; text: string }[] = []
  const violations: string[] = []
  for (const file of files) {
    if (isSkippedScanPath(file)) continue
    if (isForbiddenSource(file)) {
      violations.push(`refusing to parse licensed pack or himsa13 fixture: ${file}`)
      continue
    }
    texts.push({ file, text: read(file) })
  }
  return { texts, violations }
}

export async function auditIntegrationInclude(input: {
  repoRoot: string
  unit: IncludeRoot
  integration: IncludeRoot
  exclusions: readonly IntegrationExclusion[]
}): Promise<string[]> {
  const scannedFiles = await filesMatchingGlobs(input.repoRoot, [input.unit, input.integration])
  const ciSelected = await filesMatchingGlobs(input.repoRoot, [input.integration])
  const { texts, violations } = readScanTexts(scannedFiles, (file) =>
    readFileSync(path.join(input.repoRoot, file), 'utf8'),
  )
  const gatedFiles = texts
    .filter((entry) => isDatabaseGated(entry.file, entry.text))
    .map((entry) => entry.file)
  return [
    ...violations,
    ...integrationIncludeViolations({
      scannedFiles,
      gatedFiles,
      ciSelected,
      exclusions: input.exclusions,
    }),
  ].sort()
}

export async function loadIntegrationInclude(
  repoRoot: string,
  flag: string | undefined,
): Promise<readonly string[]> {
  const loaded = await loadConfigInclude(
    repoRoot,
    path.join(repoRoot, 'apps/api/vitest.integration.config.ts'),
    flag,
  )
  return loaded.include
}

/** CI include branch only (`ASSISTANT_COVERAGE=1`), plus the API unit include globs. */
export async function loadCiIncludeRoots(repoRoot: string): Promise<{
  unit: IncludeRoot
  integration: IncludeRoot
}> {
  const previous = process.env.ASSISTANT_COVERAGE
  process.env.ASSISTANT_COVERAGE = '1'
  try {
    const unit = await loadConfigInclude(
      repoRoot,
      path.join(repoRoot, 'apps/api/vitest.config.ts'),
      '1',
    )
    const integration = await loadConfigInclude(
      repoRoot,
      path.join(repoRoot, 'apps/api/vitest.integration.config.ts'),
      '1',
    )
    return { unit, integration }
  } finally {
    restoreEnv('ASSISTANT_COVERAGE', previous)
  }
}

export async function auditRepoIntegrationInclude(repoRoot: string): Promise<string[]> {
  const roots = await loadCiIncludeRoots(repoRoot)
  return auditIntegrationInclude({
    repoRoot,
    ...roots,
    exclusions: INTEGRATION_EXCLUSIONS,
  })
}

function importsDataSource(text: string): boolean {
  return importSpecifiers(text).some((specifier) => {
    const clean = specifier.replace(/\.(ts|js|mts|cts)$/, '')
    return clean === 'db/data-source' || clean.endsWith('/db/data-source')
  })
}

function usesDataSourceApi(text: string): boolean {
  return text.includes('.getRepository(') || text.includes('.query(') || /\.manager\b/.test(text)
}

function importsTestsIntegration(file: string, text: string): boolean {
  return importSpecifiers(text).some((specifier) =>
    specifierLandsInTestsIntegration(file, specifier),
  )
}

function specifierLandsInTestsIntegration(file: string, specifier: string): boolean {
  const normalized = specifier.replace(/\\/g, '/')
  if (normalized === 'tests/integration' || normalized.startsWith('tests/integration/')) return true
  if (normalized.includes('/tests/integration/')) return true
  if (!normalized.startsWith('.')) return false
  const resolved = path.posix.normalize(
    path.posix.join(path.posix.dirname(toPosix(file)), normalized),
  )
  return resolved === 'tests/integration' || resolved.startsWith('tests/integration/')
}

function importSpecifiers(text: string): string[] {
  const specs: string[] = []
  for (const match of text.matchAll(IMPORT_SPECIFIER)) {
    if (match[1] != null) specs.push(match[1])
  }
  for (const match of text.matchAll(DYNAMIC_IMPORT)) {
    if (match[1] != null) specs.push(match[1])
  }
  return specs
}

async function loadConfigInclude(
  repoRoot: string,
  configPath: string,
  flag: string | undefined,
): Promise<IncludeRoot> {
  const previous = process.env.ASSISTANT_COVERAGE
  try {
    if (flag == null) delete process.env.ASSISTANT_COVERAGE
    else process.env.ASSISTANT_COVERAGE = flag
    const mod = (await import(
      `${pathToFileURL(configPath).href}?gate=${configStamp()}`
    )) as VitestConfigModule
    const include = mod.default.test?.include
    if (include == null) throw new Error(`vitest config has no test.include: ${configPath}`)
    const cwd = mod.default.test?.root ?? mod.default.root ?? path.dirname(configPath)
    return { cwd: path.resolve(repoRoot, cwd), include: [...include] }
  } finally {
    restoreEnv('ASSISTANT_COVERAGE', previous)
  }
}

let configSerial = 0

function configStamp(): number {
  configSerial += 1
  return configSerial
}

function restoreEnv(name: string, previous: string | undefined): void {
  if (previous == null) delete process.env[name]
  else process.env[name] = previous
}

function repoRelative(repoRoot: string, file: string): string {
  const rel = path.relative(repoRoot, file)
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`file is outside the workspace: ${file}`)
  }
  return toPosix(rel)
}

function toPosix(file: string): string {
  return file.split(path.sep).join('/')
}
