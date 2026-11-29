import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { memberSlugsPath, zodKeyPaths } from './jsonKeyArtifacts.js'

describe('json key artifacts', () => {
  it('rejects a member_slugs_json type that is not string[]', () => {
    const dir = mkdtempSync(join(tmpdir(), 'qvr255-slugs-'))
    const file = join(dir, 'entity.ts')
    writeFileSync(
      file,
      "class Grant {\n  @Column({ name: 'member_slugs_json' })\n  memberSlugsJson!: number[]\n}\n",
    )
    expect(() => memberSlugsPath(file)).toThrow(/no longer string\[\]/)
  })

  it('throws when a Zod wrapper is not in the reader', () => {
    const dir = mkdtempSync(join(tmpdir(), 'qvr255-zod-'))
    const file = join(dir, 'schema.ts')
    writeFileSync(
      file,
      [
        "import { z } from 'zod'",
        'export const plain = z.object({ id: z.string() })',
        'export const hidden = z.object({ id: z.string() }).brand()',
        '',
      ].join('\n'),
    )
    expect(zodKeyPaths(file, 'plain')).toEqual(['schema.id'])
    expect(() => zodKeyPaths(file, 'hidden')).toThrow(/stopped at \.brand\(\)/)
  })
})
