import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(__dirname, '../../../../../../../')
const apiSrc = path.join(repoRoot, 'apps/api/src')
const coreUiMarker = '@quiver/' + 'core-ui'
const displayKeyMarker = 'Audiogram' + 'DisplayKey'

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) {
      out.push(...sourceFiles(full))
      continue
    }
    if (name.endsWith('.ts') || name.endsWith('.tsx')) out.push(full)
  }
  return out
}

describe('audiogram display boundary', () => {
  it('QVR-68-AC6: api and scoring do not import the display key', () => {
    const offenders: string[] = []
    for (const file of sourceFiles(apiSrc)) {
      const text = readFileSync(file, 'utf8')
      if (text.includes(coreUiMarker) || text.includes(displayKeyMarker)) {
        offenders.push(path.relative(repoRoot, file))
      }
    }
    expect(offenders).toEqual([])

    const scoring = [
      'apps/api/src/services/bullseye/bullseyeMeasureExtract.ts',
      'apps/api/src/services/bullseye/bullseyeEngine.ts',
      'apps/api/src/services/arrowSpeechIndex/asiMeasureExtract.ts',
      'apps/api/src/services/arrowSpeechIndex/asiEngine.ts',
    ]
    for (const relative of scoring) {
      const text = readFileSync(path.join(repoRoot, relative), 'utf8')
      expect(text, relative).not.toContain('mostComfortableLevel')
      expect(text, relative).not.toContain('speechMostComfortableLevel')
      expect(text, relative).not.toContain('speechUncomfortableLevel')
    }
  })

  it('QVR-68-AC11: comfort and legend files render with React text', () => {
    const files = [
      'packages/core-ui/src/components/audiogram/audiogram-comfort-layer.tsx',
      'packages/core-ui/src/components/audiogram/audiogram-comfort-series.ts',
      'packages/core-ui/src/components/audiogram/audiogram-display-legend.tsx',
      'packages/core-ui/src/components/audiogram/audiogram-display-key.ts',
      'packages/core-ui/src/components/audiogram/audiogram-speech-table.tsx',
      'packages/core-ui/src/components/audiogram/audiogram-retained-measures.ts',
    ]
    for (const relative of files) {
      const text = readFileSync(path.join(repoRoot, relative), 'utf8')
      expect(text, relative).not.toContain('innerHTML')
      expect(text, relative).not.toContain('dangerouslySetInnerHTML')
      expect(text, relative).not.toContain('apps/api')
    }
  })

  it('QVR-68-AC12: no route stores the audiogram display key', () => {
    const routeDir = path.join(apiSrc, 'routes')
    const hits: string[] = []
    for (const file of sourceFiles(routeDir)) {
      const text = readFileSync(file, 'utf8')
      if (text.includes(displayKeyMarker) || text.includes('platform_setting')) {
        if (text.includes(displayKeyMarker)) hits.push(path.relative(repoRoot, file))
      }
    }
    expect(hits).toEqual([])
  })

  it('QVR-68-AC13: coverage include lists the new audiogram modules at 90', () => {
    const configs: { file: string; modules: string[] }[] = [
      {
        file: 'packages/core-ui/vitest.config.ts',
        modules: [
          'audiogram-chart.tsx',
          'audiogram-display-key.ts',
          'audiogram-display-legend.tsx',
          'audiogram-speech-table.tsx',
          'audiogram-comfort-layer.tsx',
          'audiogram-comfort-series.ts',
          'audiogram-retained-measures.ts',
          'audg-parse-tolerate.ts',
          'audg-data.ts',
          'audiogram-symbols.tsx',
        ],
      },
      {
        file: 'apps/api/vitest.config.ts',
        modules: ['audgComfortLevels.ts', 'audgSectionMap.ts', 'audgWeberMasking.ts'],
      },
      {
        file: 'packages/types/vitest.config.ts',
        modules: ['audgDataV1.ts'],
      },
    ]
    for (const config of configs) {
      const source = readFileSync(path.join(repoRoot, config.file), 'utf8')
      for (const moduleName of config.modules) expect(source, config.file).toContain(moduleName)
      expect(source, config.file).toContain('perFile: true')
      expect(source, config.file).toMatch(/statements:\s*90/)
      expect(source, config.file).toMatch(/branches:\s*90/)
      expect(source, config.file).toMatch(/functions:\s*90/)
      expect(source, config.file).toMatch(/lines:\s*90/)
    }
  })

  it('QVR-68-AC14: the operator page names the comfort elements and the table', () => {
    const page = readFileSync(path.join(repoRoot, 'docs/noah-clinical-measures.md'), 'utf8')
    const synced = readFileSync(
      path.join(repoRoot, 'apps/api/content/operator-docs/noah-clinical-measures.md'),
      'utf8',
    )
    for (const text of [page, synced]) {
      expect(text).toContain('MostComfortableLevel')
      expect(text).toContain('SpeechMostComfortableLevel')
      expect(text).toContain('SpeechUncomfortableLevel')
      expect(text).toContain('SpeechMostComfortablePoint')
      expect(text).toContain('SpeechUncomfortablePoint')
      expect(text).toContain('WeberValue')
      expect(text).toContain('WeberLocation')
      expect(text).toContain('Lateralization')
      expect(text).toContain('WeberPoints')
      expect(text).toContain('WeberPoint')
      expect(text).toContain('PointStatus')
      expect(text).toContain('AdditionalMaskingPoint')
      expect(text).toContain('AdditionalMaskingLevel')
      expect(text).toContain('Weber is listed in the table')
      expect(text).toContain('additional masking is listed there when that entry is on')
      expect(text).toContain('This bundle does not run the clinical-measures backfill')
    }
  })
})
