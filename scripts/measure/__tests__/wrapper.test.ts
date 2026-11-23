import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { applyMeasureCoverage } from '../coverageConfig'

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
    expect(wrapped.test?.coverage?.thresholds).toEqual({})
    expect(wrapped.test?.coverage?.include).toEqual(['src/**'])
    expect(wrapped.test?.coverage).not.toBe(source.test?.coverage)
  })

  it('does not merge config, so source thresholds cannot leak through a deep merge', () => {
    const wrapper = readFileSync(path.resolve(here, '../vitest.measure.config.ts'), 'utf8')
    expect(wrapper).toContain('applyMeasureCoverage')
    expect(wrapper).not.toContain('mergeConfig')
  })
})
