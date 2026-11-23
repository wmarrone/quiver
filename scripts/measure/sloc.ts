import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { walkFiles } from './walk'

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

  const domainSpecs: { area: string; match: (relative: string) => boolean }[] = [
    {
      area: 'CDR adapters (apps/api/src/cdr)',
      match: (relative) => under(relative, 'apps/api/src/cdr') && !isTestPath(relative),
    },
    {
      area: 'CDR services (apps/api/src/services/cdr)',
      match: (relative) => under(relative, 'apps/api/src/services/cdr') && !isTestPath(relative),
    },
    {
      area: 'Suno file feed importers',
      match: (relative) =>
        under(relative, 'apps/api/src/services/cdr/sunoFeed') && !isTestPath(relative),
    },
    {
      area: 'Inbound CSV splitter',
      match: (relative) =>
        under(relative, 'apps/api/src/services/cdr/sunoSplit') && !isTestPath(relative),
    },
    {
      area: 'Sage republish',
      match: (relative) =>
        under(relative, 'apps/api/src/services/cdr/sagePublish') && !isTestPath(relative),
    },
    {
      area: 'VCP analytics engine',
      match: (relative) => under(relative, 'apps/api/src/services/vcp') && !isTestPath(relative),
    },
    {
      area: 'Bullseye REM scorer',
      match: (relative) =>
        under(relative, 'apps/api/src/services/bullseye') && !isTestPath(relative),
    },
    {
      area: 'Arrow Speech Index engine',
      match: (relative) =>
        under(relative, 'apps/api/src/services/arrowSpeechIndex') && !isTestPath(relative),
    },
    {
      area: 'IWMS operational services',
      match: (relative) =>
        under(relative, 'apps/api/src/services/operational') && !isTestPath(relative),
    },
    {
      area: 'IWMS locations services',
      match: (relative) =>
        under(relative, 'apps/api/src/services/locations') && !isTestPath(relative),
    },
  ]

  const domainLines = domainSpecs.map((spec) => ({
    area: spec.area,
    lines: typescriptFiles
      .filter((file) => spec.match(file.path))
      .reduce((total, file) => total + file.lines, 0),
  }))

  const inDirectory = (filePath: string, directory: string): boolean => {
    if (!filePath.startsWith(directory)) return false
    return !filePath.slice(directory.length).includes('/')
  }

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
    entities: paths.filter((file) => inDirectory(file, 'apps/api/src/entities/')).length,
    migrations: paths.filter((file) => inDirectory(file, 'apps/api/src/migrations/')).length,
    routeFiles: paths.filter((file) => file.startsWith('apps/api/src/routes/')).length,
    routeModules: typescriptFiles.filter(
      (file) => file.path.startsWith('apps/api/src/routes/') && !file.test,
    ).length,
    serviceFiles: paths.filter(
      (file) => file.startsWith('apps/api/src/services/') && !file.endsWith('.test.ts'),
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
