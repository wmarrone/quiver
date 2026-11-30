import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

const apiRoot = path.resolve(__dirname, '../../..')
const integrationConfigUrl = pathToFileURL(path.join(apiRoot, 'vitest.integration.config.ts')).href

const AC11_FILES = [
  'apps/api/src/__tests__/contacts/contactsVendors.api.integration.test.ts',
  'apps/api/src/__tests__/opsScope/opsXOrgContextWrite.api.integration.test.ts',
]

const QVR_178_FILES = [
  'apps/api/src/__tests__/opsScope/opsPortfolioScoping.api.integration.test.ts',
  'apps/api/src/__tests__/opsScope/ownerScopedAssignment.api.integration.test.ts',
]

type VitestConfigModule = {
  default: {
    test?: {
      include?: string[]
    }
  }
}

async function loadIntegrationInclude(flag: string | undefined): Promise<string[]> {
  const previous = process.env.ASSISTANT_COVERAGE
  try {
    if (flag == null) delete process.env.ASSISTANT_COVERAGE
    else process.env.ASSISTANT_COVERAGE = flag
    vi.resetModules()
    const mod = (await import(integrationConfigUrl)) as VitestConfigModule
    const include = mod.default.test?.include
    if (include == null) throw new Error('integration config has no test.include')
    return [...include]
  } finally {
    if (previous == null) delete process.env.ASSISTANT_COVERAGE
    else process.env.ASSISTANT_COVERAGE = previous
  }
}

describe('ac11 probes stay on the CI integration include', () => {
  afterEach(() => {
    vi.resetModules()
  })

  it('lists both probe files on the covered and uncovered include branches', async () => {
    const unset = await loadIntegrationInclude(undefined)
    const covered = await loadIntegrationInclude('1')
    for (const file of AC11_FILES) {
      expect(unset).toContain(file)
      expect(covered).toContain(file)
    }
  })

  it('QVR-178-CI-01 lists the ops portfolio and owner-scoped assignment files on both branches', async () => {
    const unset = await loadIntegrationInclude(undefined)
    const covered = await loadIntegrationInclude('1')
    for (const file of QVR_178_FILES) {
      expect(unset).toContain(file)
      expect(covered).toContain(file)
    }
  })
})
