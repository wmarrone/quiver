import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { configDefaults } from 'vitest/config'

const apiRoot = path.resolve(__dirname, '../../..')
const integrationConfigUrl = pathToFileURL(path.join(apiRoot, 'vitest.integration.config.ts')).href
const unitConfigUrl = pathToFileURL(path.join(apiRoot, 'vitest.config.ts')).href
const QUESTIONNAIRE_INTEGRATION_FILE =
  'apps/api/src/__tests__/guest/questionnaireCore.api.integration.test.ts'
const UNIT_EXCLUDE = 'src/__tests__/guest/questionnaireCore.api.integration.test.ts'

type VitestConfigModule = {
  default: {
    test?: {
      include?: string[]
      exclude?: string[]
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

describe('questionnaireIntegrationFileIsOnBothIncludeLists', () => {
  afterEach(() => {
    vi.resetModules()
  })

  it('keeps the questionnaire integration file on both include branches and off the unit run', async () => {
    const unset = await loadIntegrationInclude(undefined)
    const covered = await loadIntegrationInclude('1')
    expect(unset).toContain(QUESTIONNAIRE_INTEGRATION_FILE)
    expect(covered).toContain(QUESTIONNAIRE_INTEGRATION_FILE)

    vi.resetModules()
    const unit = (await import(unitConfigUrl)) as VitestConfigModule
    const exclude = unit.default.test?.exclude ?? []
    expect(exclude).toContain(UNIT_EXCLUDE)
    for (const pattern of configDefaults.exclude) {
      expect(exclude).toContain(pattern)
    }
  })
})
