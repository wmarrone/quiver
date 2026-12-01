import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(THIS_DIR, '../../../..')
const CARE_PRESENTER_DIR = path.join(REPO_ROOT, 'packages/care-presenter')
const CARE_APP_DIR = path.join(REPO_ROOT, 'apps/care')

function collectSourceFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return []
  const out: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(full))
    } else if (/\.(ts|tsx|js|mjs|cjs)$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

const IMPORT_RE =
  /^\s*(?:import\s+[^'"]*from\s+|import\s*\(|export\s+[^'"]*from\s+|(?:const|let|var)\s+[^=]+=\s*require\s*\()\s*['"]([^'"]+)['"]/gm

function extractSpecifiers(content: string): string[] {
  const specs: string[] = []
  let match: RegExpExecArray | null
  IMPORT_RE.lastIndex = 0
  while ((match = IMPORT_RE.exec(content)) !== null) {
    specs.push(match[1]!)
  }
  return specs
}

const QUIVER_SCOPE = '@quiver'
const FORBIDDEN_API_CLIENT = `${QUIVER_SCOPE}/api-client`
const FORBIDDEN_CORE_UI = `${QUIVER_SCOPE}/core-ui`

describe('QVR-224-AC7d: care-presenter and PresenterWall package boundary + ESLint rule proof', () => {
  it('forbids the API client, core UI, and apps/web imports in packages/care-presenter and apps/care/src/PresenterWall.tsx', () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(CARE_PRESENTER_DIR, 'package.json'), 'utf8'),
    ) as {
      dependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    }
    const allDeps = { ...pkg.dependencies, ...pkg.devDependencies }
    expect(allDeps[FORBIDDEN_API_CLIENT]).toBeUndefined()
    expect(allDeps[FORBIDDEN_CORE_UI]).toBeUndefined()

    const files = [
      ...collectSourceFiles(path.join(CARE_PRESENTER_DIR, 'src')),
      path.join(CARE_APP_DIR, 'src/PresenterWall.tsx'),
    ]
    expect(files.length).toBeGreaterThan(0)

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8')
      const specifiers = extractSpecifiers(content)
      for (const spec of specifiers) {
        expect(spec, `${path.relative(REPO_ROOT, file)} imports forbidden ${spec}`).not.toMatch(
          /^@quiver\/(api-client|core-ui)(\/|$)/,
        )
        expect(spec, `${path.relative(REPO_ROOT, file)} imports apps/web or apps/api`).not.toMatch(
          /apps\/(web|api)\//,
        )
      }
    }
  })

  it('proves the root ESLint no-restricted-imports rule fails on a deliberate forbidden API client import', async () => {
    const eslint = new ESLint({
      cwd: REPO_ROOT,
      overrideConfigFile: path.join(REPO_ROOT, 'eslint.config.mjs'),
    })

    const badTarget = path.join(
      CARE_PRESENTER_DIR,
      'src/careScreens/p02UnaidedResults/__virtualViolation.ts',
    )
    const results = await eslint.lintText(
      `import { ApiClient } from '${FORBIDDEN_API_CLIENT}'\nexport const client = ApiClient\n`,
      { filePath: badTarget },
    )
    const messages = results.flatMap((r) => r.messages)
    const restricted = messages.filter(
      (m) => m.ruleId === 'no-restricted-imports' && m.severity === 2,
    )
    expect(restricted.length).toBeGreaterThanOrEqual(1)
    expect(restricted[0]?.message).toContain(FORBIDDEN_API_CLIENT)
  }, 30_000)
})
