import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(__dirname, '../../../../..')
const apiRoot = path.resolve(__dirname, '../../..')
const fixtureDir = path.join(apiRoot, 'integration-db-gate-fixtures')

type Exclusion = { file: string; reason: string }

type GateModule = {
  auditRepoIntegrationInclude: (root: string) => Promise<string[]>
  databaseGateSignals: (file: string, text: string) => string[]
  filesMatchingGlobs: (
    root: string,
    groups: { cwd: string; include: readonly string[] }[],
  ) => Promise<string[]>
  integrationIncludeViolations: (input: {
    scannedFiles: readonly string[]
    gatedFiles: readonly string[]
    ciSelected: readonly string[]
    exclusions: readonly Exclusion[]
  }) => string[]
  isForbiddenSource: (file: string) => boolean
  isSkippedScanPath: (file: string) => boolean
  loadIntegrationInclude: (root: string, flag: string | undefined) => Promise<string[]>
  readScanTexts: (
    files: readonly string[],
    read: (file: string) => string,
  ) => { texts: { file: string; text: string }[]; violations: string[] }
}

const GUARD_FILES = [
  'apps/api/src/__tests__/contacts/contactsVendors.api.integration.test.ts',
  'apps/api/src/__tests__/opsScope/opsXOrgContextWrite.api.integration.test.ts',
  'apps/api/src/__tests__/guest/questionnaireCore.api.integration.test.ts',
]

const ALREADY_SELECTED = [
  'apps/api/src/__tests__/nonclinicalScope/ouAccessSubdivision.api.integration.test.ts',
  'apps/api/src/__tests__/orgRelationships/orgRelationships.api.integration.test.ts',
  'apps/api/src/__tests__/orgNetwork/orgNetwork.api.integration.test.ts',
  'apps/api/src/__tests__/guest/guestWorkflow.api.integration.test.ts',
  'apps/api/src/__tests__/contacts/contactsVendors.api.integration.test.ts',
  'apps/api/src/__tests__/guest/questionnaireCore.api.integration.test.ts',
  'apps/api/src/__tests__/orgs/practiceGroupFlip.integration.test.ts',
  'apps/api/src/__tests__/orgs/practiceGroupTypeTransitions.integration.test.ts',
  'apps/api/src/__tests__/migrations/practiceGroupRoles.integration.test.ts',
  'apps/api/src/__tests__/orgs/practiceGroupRoles.api.integration.test.ts',
  'apps/api/src/__tests__/orgs/practiceGroupGrantWriters.integration.test.ts',
  'apps/api/src/__tests__/opsScope/opsPortfolioScoping.api.integration.test.ts',
  'apps/api/src/__tests__/opsScope/ownerScopedAssignment.api.integration.test.ts',
]

const ASSISTANT_BEARER = 'apps/api/src/middleware/__tests__/assistantBearer.test.ts'

const QVR85_ITEMS: Record<string, number> = {
  'users/users.api.integration.test.ts': 3,
  'operatingUnits/operatingUnits.api.integration.test.ts': 7,
  'orgProfile/orgProfile.api.integration.test.ts': 8,
  'locationTags/locationTags.api.integration.test.ts': 9,
  'locations/locations.api.integration.test.ts': 12,
  'migrations/retireFranchiseAndBuyingGroup.integration.test.ts': 13,
  'operatingUnits/groupMembershipCascade.integration.test.ts': 14,
  'entities/entity.integration.test.ts': 16,
  'cdr/ehrLists.api.test.ts': 17,
  'cdr/ehrUsers.api.test.ts': 18,
}

const SIGNAL_FIXTURES: { name: string; file: string; signals: string[] }[] = [
  {
    name: 'flag.txt',
    file: 'apps/api/src/__tests__/zz/sample.test.ts',
    signals: ['integration-flag'],
  },
  {
    name: 'helper-guard.txt',
    file: 'apps/api/src/__tests__/zz/sample.test.ts',
    signals: ['helper-guard'],
  },
  {
    name: 'helper-enabled-fn.txt',
    file: 'apps/api/src/__tests__/zz/sample.test.ts',
    signals: ['helper-enabled-fn'],
  },
  {
    name: 'helper-describe.txt',
    file: 'apps/api/src/__tests__/zz/sample.test.ts',
    signals: ['helper-describe'],
  },
  {
    name: 'helper-enabled-const.txt',
    file: 'apps/api/src/__tests__/zz/sample.test.ts',
    signals: ['helper-enabled-const'],
  },
  {
    name: 'initialize.txt',
    file: 'apps/api/src/__tests__/zz/sample.test.ts',
    signals: ['initialize'],
  },
  {
    name: 'migrations.txt',
    file: 'apps/api/src/__tests__/zz/sample.test.ts',
    signals: ['run-migrations'],
  },
  {
    name: 'construct-data-source.txt',
    file: 'apps/api/src/__tests__/zz/sample.test.ts',
    signals: ['construct-data-source'],
  },
  {
    name: 'data-source-repository.txt',
    file: 'apps/api/src/__tests__/zz/sample.test.ts',
    signals: ['data-source-usage'],
  },
  {
    name: 'data-source-query.txt',
    file: 'apps/api/src/__tests__/zz/sample.test.ts',
    signals: ['data-source-usage'],
  },
  {
    name: 'data-source-manager.txt',
    file: 'apps/api/src/__tests__/zz/sample.test.ts',
    signals: ['data-source-usage'],
  },
  {
    name: 'import-tests-integration.txt',
    file: 'apps/api/src/__tests__/zz/sample.test.ts',
    signals: ['tests-integration-import'],
  },
  {
    name: 'import-relative.txt',
    file: 'tests/integration/zz/sample.test.ts',
    signals: ['tests-integration-import'],
  },
]

async function loadGate(): Promise<GateModule> {
  return import(pathToFileURL(path.join(apiRoot, 'integrationDbGate.ts')).href)
}

async function loadExclusions(): Promise<readonly Exclusion[]> {
  const mod = (await import(
    pathToFileURL(path.join(apiRoot, 'integrationExclusions.ts')).href
  )) as { INTEGRATION_EXCLUSIONS: readonly Exclusion[] }
  return mod.INTEGRATION_EXCLUSIONS
}

function fixture(name: string): string {
  return readFileSync(path.join(fixtureDir, name), 'utf8')
}

describe('integration database gate', () => {
  it.each(SIGNAL_FIXTURES)('flags $name', async ({ name, file, signals }) => {
    const { databaseGateSignals } = await loadGate()
    expect(databaseGateSignals(file, fixture(name))).toEqual(signals)
  })

  it('does not flag an import of the data source without repository use', async () => {
    const { databaseGateSignals } = await loadGate()
    expect(
      databaseGateSignals(
        'apps/api/src/__tests__/zz/sample.test.ts',
        fixture('negative-import-only.txt'),
      ),
    ).toEqual([])
  })

  it('does not flag repository use without that import', async () => {
    const { databaseGateSignals } = await loadGate()
    expect(
      databaseGateSignals(
        'apps/api/src/__tests__/zz/sample.test.ts',
        fixture('negative-usage.txt'),
      ),
    ).toEqual([])
  })

  it('does not flag a relative import that stays outside the integration tree', async () => {
    const { databaseGateSignals } = await loadGate()
    expect(
      databaseGateSignals(
        'apps/api/src/__tests__/zz/sample.test.ts',
        fixture('import-relative.txt'),
      ),
    ).toEqual([])
  })

  it('does not flag near-miss names or a plain unit file', async () => {
    const { databaseGateSignals } = await loadGate()
    const file = 'apps/api/src/__tests__/zz/sample.test.ts'
    expect(databaseGateSignals(file, fixture('negative-near.txt'))).toEqual([])
    expect(databaseGateSignals(file, fixture('negative-plain.txt'))).toEqual([])
  })

  it('flags a non-test file when an include glob matches it', async () => {
    const { databaseGateSignals, filesMatchingGlobs } = await loadGate()
    const root = mkdtempSync(path.join(tmpdir(), 'gate-'))
    mkdirSync(path.join(root, 'src', 'http'), { recursive: true })
    const text = fixture('migrations.txt')
    writeFileSync(path.join(root, 'src', 'http', 'helper.ts'), text)
    const matched = await filesMatchingGlobs(root, [{ cwd: root, include: ['src/http/**/*.ts'] }])
    expect(matched).toEqual(['src/http/helper.ts'])
    expect(databaseGateSignals('src/http/helper.ts', text)).toEqual(['run-migrations'])
  })

  it('skips node_modules and the sanitize package', async () => {
    const { filesMatchingGlobs, isSkippedScanPath } = await loadGate()
    expect(isSkippedScanPath('apps/api/node_modules/pkg/a.test.ts')).toBe(true)
    expect(isSkippedScanPath('infra/ops/sanitize/src/a.integration.test.ts')).toBe(true)
    const root = mkdtempSync(path.join(tmpdir(), 'gate-'))
    mkdirSync(path.join(root, 'node_modules', 'pkg'), { recursive: true })
    mkdirSync(path.join(root, 'infra', 'ops', 'sanitize', 'src'), { recursive: true })
    mkdirSync(path.join(root, 'src'), { recursive: true })
    writeFileSync(path.join(root, 'node_modules', 'pkg', 'a.test.ts'), 'describe("x", () => {})')
    writeFileSync(
      path.join(root, 'infra', 'ops', 'sanitize', 'src', 'b.integration.test.ts'),
      'describe("y", () => {})',
    )
    writeFileSync(path.join(root, 'src', 'c.test.ts'), 'describe("z", () => {})')
    const matched = await filesMatchingGlobs(root, [{ cwd: root, include: ['**/*.test.ts'] }])
    expect(matched).toEqual(['src/c.test.ts'])
  })

  it('refuses licensed packs and the himsa13 records tree without reading them', async () => {
    const { isForbiddenSource, readScanTexts } = await loadGate()
    const pack = 'apps/api/src/cdr/adapters/suno/__tests__/himsa13/records/pack.xml'
    expect(isForbiddenSource(pack)).toBe(true)
    expect(isForbiddenSource('notes.nhax')).toBe(true)
    expect(isForbiddenSource('notes.bin')).toBe(true)
    expect(isForbiddenSource('notes.nha')).toBe(true)
    expect(
      isForbiddenSource('apps/api/src/cdr/adapters/suno/__tests__/himsa13/himsa13Records.test.ts'),
    ).toBe(false)
    const seen: string[] = []
    const result = readScanTexts([pack, 'apps/api/src/http/ok.test.ts'], (file) => {
      seen.push(file)
      return 'plain'
    })
    expect(seen).toEqual(['apps/api/src/http/ok.test.ts'])
    expect(result.violations).toEqual([
      `refusing to parse licensed pack or himsa13 fixture: ${pack}`,
    ])
  })

  it('passes a false positive that is excluded with a reason', async () => {
    const { integrationIncludeViolations } = await loadGate()
    const file = 'apps/api/src/__tests__/zz/false-positive.test.ts'
    expect(
      integrationIncludeViolations({
        scannedFiles: [file],
        gatedFiles: [file],
        ciSelected: [],
        exclusions: [{ file, reason: 'env stub, no DB' }],
      }),
    ).toEqual([])
  })

  it('fails when a file is selected and excluded', async () => {
    const { integrationIncludeViolations } = await loadGate()
    const file = 'apps/api/src/__tests__/guest/guestWorkflow.api.integration.test.ts'
    expect(
      integrationIncludeViolations({
        scannedFiles: [file],
        gatedFiles: [file],
        ciSelected: [file],
        exclusions: [{ file, reason: 'temporary' }],
      }),
    ).toEqual([`file is selected and excluded: ${file}`])
  })

  it('does not count a file selected only when ASSISTANT_COVERAGE is unset', async () => {
    const { integrationIncludeViolations } = await loadGate()
    const file = 'apps/api/src/__tests__/zz/unset-only.test.ts'
    const unsetInclude = [file]
    const coveredInclude: string[] = []
    expect(unsetInclude).toContain(file)
    expect(
      integrationIncludeViolations({
        scannedFiles: [file],
        gatedFiles: [file],
        ciSelected: coveredInclude,
        exclusions: [],
      }),
    ).toEqual([`database-gated file is neither selected nor excluded: ${file}`])
  })

  it('excludes the twelve not-selected files with reasons', async () => {
    const exclusions = await loadExclusions()
    expect(exclusions).toHaveLength(12)
    const files = exclusions.map((entry) => entry.file)
    expect(new Set(files).size).toBe(files.length)
    for (const [suffix, item] of Object.entries(QVR85_ITEMS)) {
      const entry = exclusions.find((candidate) => candidate.file.endsWith(suffix))
      expect(entry, suffix).toBeDefined()
      expect(entry?.reason.startsWith(`QVR-85 item ${item}:`)).toBe(true)
      expect(entry?.reason).toContain('migrate-once-per-shard')
      expect(entry?.reason).toContain('integration path list')
    }
    const entity = exclusions.find((entry) =>
      entry.file.endsWith('entities/entity.integration.test.ts'),
    )
    expect(entity?.reason).toContain('The in-memory block moves to `entity.unit.test.ts` first.')
    const guardSuffix = ['support/', 'integration', 'DbGuard.test.ts'].join('')
    for (const suffix of ['auth/authRateLimit.test.ts', guardSuffix]) {
      const entry = exclusions.find((candidate) => candidate.file.endsWith(suffix))
      expect(entry?.reason).toBe('env stub, no DB')
    }
    expect(exclusions.some((entry) => entry.file === ASSISTANT_BEARER)).toBe(false)
  })

  it('keeps assistant bearer on the CI include and off the exclusion list', async () => {
    const { loadIntegrationInclude } = await loadGate()
    const exclusions = await loadExclusions()
    const covered = await loadIntegrationInclude(repoRoot, '1')
    const unset = await loadIntegrationInclude(repoRoot, undefined)
    expect(covered).toContain(ASSISTANT_BEARER)
    expect(unset).not.toContain(ASSISTANT_BEARER)
    expect(exclusions.some((entry) => entry.file === ASSISTANT_BEARER)).toBe(false)
  })

  it('selects the existing include guards and reconciles every gated file', async () => {
    const { auditRepoIntegrationInclude, loadIntegrationInclude } = await loadGate()
    const exclusions = await loadExclusions()
    const covered = await loadIntegrationInclude(repoRoot, '1')
    for (const file of [...GUARD_FILES, ...ALREADY_SELECTED]) {
      expect(covered, file).toContain(file)
      expect(exclusions.some((entry) => entry.file === file)).toBe(false)
    }
    expect(await auditRepoIntegrationInclude(repoRoot)).toEqual([])
  })
})
