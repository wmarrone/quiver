import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

describe('sanitize image', () => {
  it('builds the JavaScript stages on the builder platform and rejects a native addon', () => {
    const text = readFileSync(fileURLToPath(new URL('../../Dockerfile', import.meta.url)), 'utf8')
    expect(text).toContain('FROM --platform=$BUILDPLATFORM')
    expect(text.indexOf('deploy --prod')).toBeLessThan(text.indexOf("name '*.node'"))
    expect(text).toContain("find /out \\( -name '*.node' -o -name 'binding.gyp' \\)")
    expect(text).toContain('determination-addendum-bad-values.md')
  })
})
