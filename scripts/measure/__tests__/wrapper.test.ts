import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { applyMeasureCoverage } from '../coverageConfig.js'

const here = path.dirname(fileURLToPath(import.meta.url))

describe('measure coverage wrapper', () => {
  it('replaces coverage thresholds without mutating the CI config', async () => {
    delete process.env.ASSISTANT_COVERAGE
    const configPath = path.resolve(here, '../../../apps/api/vitest.config.ts')
    const loaded = (await import(configPath)) as {
      default: {
        test?: { coverage?: { include?: string[]; thresholds?: { statements?: number } } }
      }
    }
    const source = loaded.default
    const before = structuredClone(source.test?.coverage)

    const wrapped = applyMeasureCoverage(source, {
      reportsDirectory: '/tmp/quiver-measure',
      include: ['src/**'],
      packageRoot: path.resolve(here, '../../../apps/api'),
    })

    expect(source.test?.coverage).toEqual(before)
    expect(before?.thresholds).toMatchObject({
      statements: 90,
      branches: 90,
      functions: 90,
      lines: 90,
    })
    expect(before?.include?.length).toBeGreaterThan(0)
    expect(before?.include).not.toContain('src/**')
    const wrappedCoverage = wrapped.test?.coverage
    const wrappedThresholds =
      wrappedCoverage != null && 'thresholds' in wrappedCoverage
        ? wrappedCoverage.thresholds
        : undefined
    const wrappedInclude =
      wrappedCoverage != null && 'include' in wrappedCoverage ? wrappedCoverage.include : undefined
    expect(wrappedThresholds).toEqual({})
    expect(wrappedInclude).toEqual(['src/**'])
    expect(wrapped.test?.coverage).not.toBe(source.test?.coverage)
  })

  it('loads the measure wrapper and empties coverage thresholds', async () => {
    process.env.MEASURE_SOURCE_CONFIG = path.resolve(here, '../../../apps/api/vitest.config.ts')
    process.env.MEASURE_REPORTS_DIR = '/tmp/quiver-measure'
    process.env.MEASURE_PACKAGE_ROOT = path.resolve(here, '../../../apps/api')
    process.env.MEASURE_COVERAGE_INCLUDE = 'src/**'
    const loaded = (await import('../vitest.measure.config.js')) as {
      default:
        | (() => Promise<{ test?: { coverage?: { thresholds?: unknown } }; envFile?: unknown }>)
        | {
            test?: { coverage?: { thresholds?: unknown } }
            envFile?: unknown
          }
    }
    const exported = loaded.default
    const config = typeof exported === 'function' ? await exported() : exported
    expect(config.test?.coverage?.thresholds).toEqual({})
    expect(config.envFile).toBe(false)
  })
})
