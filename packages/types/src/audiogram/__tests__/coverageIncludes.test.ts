import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..')

describe('audiogram coverage includes', () => {
  it('keeps the QVR-69 coverage includes on the modules this slice edits', () => {
    const types = readFileSync(path.join(repoRoot, 'packages/types/vitest.config.ts'), 'utf8')
    const coreUi = readFileSync(path.join(repoRoot, 'packages/core-ui/vitest.config.ts'), 'utf8')
    expect(types).toContain('src/audiogram/audgDataV1.ts')
    expect(coreUi).toContain('src/components/audiogram/audg-data.ts')
    expect(coreUi).toContain('src/components/audiogram/audiogram-symbols.tsx')
    expect(coreUi).toContain('src/components/bullseye/bullseye-chart.tsx')
    expect(types).toContain('src/marketingListName.ts')
  })
})
