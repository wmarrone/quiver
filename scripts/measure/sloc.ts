import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { walkFiles } from './walk.js'

/** Newline count, matching `wc -l` (a file with no trailing newline under-counts the last line). */
export function lineCount(text: string): number {
  if (text.length === 0) return 0
  let newlines = 0
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) newlines += 1
  }
  return newlines
}

export function isTypeScriptPath(relativePath: string): boolean {
  return relativePath.endsWith('.ts') || relativePath.endsWith('.tsx')
}

export function isTestPath(relativePath: string): boolean {
  const typescript = relativePath.endsWith('.ts') || relativePath.endsWith('.tsx')
  if (!typescript) return false
  return (
    relativePath.includes('/__tests__/') ||
    relativePath.includes('/__mocks__/') ||
    /\.(test|spec)\.(ts|tsx)$/.test(relativePath)
  )
}

/** Production TypeScript under a `src/` tree. Tests and non-TS files are excluded. */
export function isProductionSrc(relativePath: string): boolean {
  if (isTestPath(relativePath)) return false
  if (!relativePath.endsWith('.ts') && !relativePath.endsWith('.tsx')) return false
  return relativePath.includes('/src/')
}

export type AreaCount = { area: string; files: number; lines: number }

export type FileLines = { path: string; lines: number; test: boolean }

export type SlocReport = {
  totalFiles: number
  totalLines: number
  testFiles: number
  testLines: number
  productionLines: number
  testRatio: number | null
  areas: AreaCount[]
  cognitoAndBranding: AreaCount
  entities: number
  migrations: number
  /** Every `.ts` file under `apps/api/src/routes/`, including tests. Matches the fallback `find`. */
  routeFiles: number
  /** Route files that are not tests. */
  routeModules: number
  serviceFiles: number
  /** Every `.tsx` file under `apps/web/src/components/`, including tests. Matches the fallback `find`. */
  componentFiles: number
  /** Component files that are not tests. */
  reactComponents: number
  terraformLines: number
  domainLines: { area: string; lines: number }[]
  typescriptFiles: FileLines[]
}

const DOMAIN_ROOTS: { area: string; root: string }[] = [
  { area: 'CDR adapters (apps/api/src/cdr)', root: 'apps/api/src/cdr' },
  { area: 'CDR services (apps/api/src/services/cdr)', root: 'apps/api/src/services/cdr' },
  { area: 'Suno file feed importers', root: 'apps/api/src/services/cdr/sunoFeed' },
  { area: 'Inbound CSV splitter', root: 'apps/api/src/services/cdr/sunoSplit' },
  { area: 'Sage republish', root: 'apps/api/src/services/cdr/sagePublish' },
  { area: 'VCP analytics engine', root: 'apps/api/src/services/vcp' },
  { area: 'Bullseye REM scorer', root: 'apps/api/src/services/bullseye' },
  { area: 'Arrow Speech Index engine', root: 'apps/api/src/services/arrowSpeechIndex' },
  { area: 'IWMS operational services', root: 'apps/api/src/services/operational' },
  { area: 'IWMS locations services', root: 'apps/api/src/services/locations' },
]

export function domainScopeLines(
  files: FileLines[],
): { area: string; prod: number; test: number }[] {
  return DOMAIN_ROOTS.map((domain) => {
    const matched = files.filter((file) => under(file.path, domain.root))
    return {
      area: domain.area,
      prod: matched.filter((file) => !file.test).reduce((total, file) => total + file.lines, 0),
      test: matched.filter((file) => file.test).reduce((total, file) => total + file.lines, 0),
    }
  })
}

const AREAS = [
  'apps/api',
  'apps/web/src',
  'packages/types/src',
  'packages/core-ui/src',
  'packages/api-client/src',
  'apps/care',
  'apps/apex',
]

function under(relativePath: string, prefix: string): boolean {
  return relativePath === prefix || relativePath.startsWith(`${prefix}/`)
}

async function readLines(repoRoot: string, relativePath: string): Promise<number> {
  const text = await readFile(path.join(repoRoot, relativePath), 'utf8')
  return lineCount(text)
}

export async function collectSloc(repoRoot: string): Promise<SlocReport> {
  const typescriptPaths = await walkFiles(repoRoot, isTypeScriptPath)
  const terraformPaths = await walkFiles(
    repoRoot,
    (relative) => relative.startsWith('infra/') && relative.endsWith('.tf'),
  )
  const typescriptFiles: FileLines[] = []
  for (const relative of typescriptPaths) {
    typescriptFiles.push({
      path: relative,
      lines: await readLines(repoRoot, relative),
      test: isTestPath(relative),
    })
  }
  let terraformLines = 0
  for (const relative of terraformPaths) terraformLines += await readLines(repoRoot, relative)

  const totalLines = typescriptFiles.reduce((total, file) => total + file.lines, 0)
  const testLines = typescriptFiles.reduce((total, file) => total + (file.test ? file.lines : 0), 0)
  const paths = typescriptFiles.map((file) => file.path)

  const areas: AreaCount[] = AREAS.map((area) => {
    const files = typescriptFiles.filter((file) => under(file.path, area))
    return {
      area,
      files: files.length,
      lines: files.reduce((total, file) => total + file.lines, 0),
    }
  })

  const brandingFiles = typescriptFiles.filter(
    (file) =>
      under(file.path, 'packages/cognito-email-otp-lambda') ||
      under(file.path, 'packages/email-branding'),
  )

  return summarizeSloc({
    typescriptFiles,
    paths,
    totalLines,
    testLines,
    areas,
    brandingFiles,
    terraformLines,
  })
}

function directChildCount(paths: string[], directory: string): number {
  return paths.filter((filePath) => {
    if (!filePath.startsWith(directory)) return false
    return !filePath.slice(directory.length).includes('/')
  }).length
}

function summarizeSloc(input: {
  typescriptFiles: FileLines[]
  paths: string[]
  totalLines: number
  testLines: number
  areas: AreaCount[]
  brandingFiles: FileLines[]
  terraformLines: number
}): SlocReport {
  const { typescriptFiles, paths, totalLines, testLines, areas, brandingFiles, terraformLines } =
    input
  const domainLines = domainScopeLines(typescriptFiles).map((domain) => ({
    area: domain.area,
    lines: domain.prod,
  }))
  return {
    totalFiles: typescriptFiles.length,
    totalLines,
    testFiles: typescriptFiles.filter((file) => file.test).length,
    testLines,
    productionLines: totalLines - testLines,
    testRatio: totalLines === 0 ? null : testLines / totalLines,
    areas,
    cognitoAndBranding: {
      area: 'Cognito OTP Lambda + email branding',
      files: brandingFiles.length,
      lines: brandingFiles.reduce((total, file) => total + file.lines, 0),
    },
    entities: directChildCount(paths, 'apps/api/src/entities/'),
    migrations: directChildCount(paths, 'apps/api/src/migrations/'),
    routeFiles: paths.filter((file) => file.startsWith('apps/api/src/routes/')).length,
    routeModules: typescriptFiles.filter(
      (file) => file.path.startsWith('apps/api/src/routes/') && !file.test,
    ).length,
    serviceFiles: paths.filter(
      (file) => file.startsWith('apps/api/src/services/') && !isTestPath(file),
    ).length,
    componentFiles: paths.filter(
      (file) => file.startsWith('apps/web/src/components/') && file.endsWith('.tsx'),
    ).length,
    reactComponents: typescriptFiles.filter(
      (file) =>
        file.path.startsWith('apps/web/src/components/') &&
        file.path.endsWith('.tsx') &&
        !file.test,
    ).length,
    terraformLines,
    domainLines,
    typescriptFiles,
  }
}
