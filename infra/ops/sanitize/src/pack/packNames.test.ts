import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { fileSink, localPackName, s3PackKey } from './packNames.js'

describe('packNames (QVR-121 A1)', () => {
  it('names the bucket key and the local file differently', () => {
    expect(s3PackKey('20261028-abcd1234', 'sql.gz')).toBe('packs/20261028-abcd1234.sql.gz')
    expect(localPackName('20261028-abcd1234', 'manifest.json')).toBe(
      'local-20261028-abcd1234.manifest.json',
    )
  })

  it('writes 0600 files in a 0700 directory under the key base name', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'sanitize-sink-')), 'nested', 'out')
    await fileSink(dir)('packs/x.sql.gz', Readable.from([Buffer.from('body')]))
    expect(readFileSync(join(dir, 'x.sql.gz'), 'utf8')).toBe('body')
    expect(statSync(join(dir, 'x.sql.gz')).mode & 0o777).toBe(0o600)
    expect(statSync(dir).mode & 0o777).toBe(0o700)
  })

  it('refuses an existing file without deleting it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sanitize-sink-'))
    writeFileSync(join(dir, 'x.sql.gz'), 'keep')
    await expect(fileSink(dir)('x.sql.gz', Readable.from([Buffer.from('new')]))).rejects.toThrow(
      /EEXIST/,
    )
    expect(readFileSync(join(dir, 'x.sql.gz'), 'utf8')).toBe('keep')
  })

  it('removes a partial file when the body fails', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sanitize-sink-'))
    const broken = new Readable({
      read() {
        this.destroy(new Error('broken body'))
      },
    })
    await expect(fileSink(dir)('x.sql.gz', broken)).rejects.toThrow(/broken body/)
    expect(existsSync(join(dir, 'x.sql.gz'))).toBe(false)
  })
})
