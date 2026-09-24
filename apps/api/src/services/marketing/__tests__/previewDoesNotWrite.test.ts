import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('preview does not write hits (invariant 3)', () => {
  it('preview path never saves memberships', () => {
    const src = readFileSync(join(__dirname, '../marketingSupportListService.ts'), 'utf8')
    const previewFn = src.slice(src.indexOf('async preview(args'), src.indexOf('async run('))
    expect(previewFn).toContain('evaluateList')
    expect(previewFn).not.toContain('memberships.save')
    expect(previewFn).not.toContain('memberships.create')
    expect(previewFn).not.toContain('runs.save')
    expect(previewFn).toContain('PREVIEW_DEFAULT_SAMPLE')
    expect(previewFn).not.toContain('POSITIVE_INFINITY')
    expect(previewFn).toContain('columnKeys')
    expect(src).toContain("orderBy('m.hitAt', 'DESC')")
    expect(src).not.toContain("orderBy('m.hit_at'")
  })
})
