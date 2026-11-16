import { Readable, Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { gunzipSync, gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { emptyReportJson, extractPack, reportFrame, sqlMember } from './packArchive.js'

describe('pack archive', () => {
  it('round-trips the report and the dump, and still reads an old pack', () => {
    const frame = reportFrame(JSON.stringify({ columns: [{ table: 'patient', rows_affected: 0 }] }))
    const sql = Buffer.from('CREATE TABLE t (id INT);\n')
    const extracted = extractPack(Buffer.concat([frame, sql]))
    expect(extracted.report).toContain('patient')
    expect(extracted.sql.toString('utf8')).toContain('CREATE TABLE')
    expect(extractPack(Buffer.from('CREATE TABLE old (id INT);\n')).sql.toString('utf8')).toContain(
      'old',
    )
    expect(extractPack(gzipSync(Buffer.concat([frame, sql])))).toBeDefined()
    const gzipped = gzipSync(Buffer.concat([frame, sql]))
    expect(extractPack(gunzipSync(gzipped)).sql.toString('utf8')).toBe(sql.toString('utf8'))
    expect(emptyReportJson()).toContain('columns')
  })

  it('refuses a frame that is missing a member', () => {
    expect(() => extractPack(Buffer.from('quiver-pack/1\nnope'))).toThrow(/edge-case-report/)
    const named = Buffer.from('quiver-pack/1\nname edge-case-report.json\n')
    expect(() => extractPack(named)).toThrow(/length/)
    const badLength = Buffer.from('quiver-pack/1\nname edge-case-report.json\nnope\n')
    expect(() => extractPack(badLength)).toThrow(/length/)
    const short = Buffer.concat([Buffer.from('quiver-pack/1\nname edge-case-report.json\n2\n{}')])
    expect(() => extractPack(short)).toThrow(/dump.sql/)
  })

  it('passes only dump.sql when the header arrives in pieces, and an old pack whole', async () => {
    const frame = reportFrame('{"columns":[]}')
    const sql = Buffer.from('SELECT 1;\n')
    const whole = Buffer.concat([frame, sql])
    const framed = await collect(sqlMember(), [
      whole.subarray(0, 8),
      whole.subarray(8, 30),
      whole.subarray(30),
    ])
    expect(framed.toString('utf8')).toBe('SELECT 1;\n')
    const old = Buffer.from('SELECT 1;\nSELECT 2;\n')
    const plain = await collect(sqlMember(), [old.subarray(0, 3), old.subarray(3)])
    expect(plain.toString('utf8')).toBe('SELECT 1;\nSELECT 2;\n')
    const split = whole.length - 4
    const rest = await collect(sqlMember(), [whole.subarray(0, split), whole.subarray(split)])
    expect(rest.toString('utf8')).toBe('SELECT 1;\n')
  })

  it('rejects a header that is not the report, never finishes, or outgrows the cap', async () => {
    await expect(collect(sqlMember(), [Buffer.from('quiver-pack/1\n')])).rejects.toThrow(/dump.sql/)
    const wrongName = Buffer.concat([Buffer.from('quiver-pack/1\n'), Buffer.alloc(40, 0x61)])
    await expect(collect(sqlMember(), [wrongName])).rejects.toThrow(/edge-case-report/)
    const huge = Buffer.concat([Buffer.from('quiver-pack/1\n'), Buffer.alloc(8_000_001)])
    await expect(collect(sqlMember(), [huge])).rejects.toThrow(/too large/)
    const wrongDump = Buffer.from(reportFrame('{}'))
    const dumpAt = wrongDump.lastIndexOf('name dump.sql')
    wrongDump.write('name nope.sql', dumpAt)
    await expect(collect(sqlMember(), [wrongDump])).rejects.toThrow(/dump.sql/)
  })
})

async function collect(member: ReturnType<typeof sqlMember>, chunks: Buffer[]): Promise<Buffer> {
  const out: Buffer[] = []
  const sink = new Writable({
    write(chunk: Buffer, _encoding, done) {
      out.push(Buffer.from(chunk))
      done()
    },
  })
  await pipeline(Readable.from(chunks), member, sink)
  return Buffer.concat(out)
}
