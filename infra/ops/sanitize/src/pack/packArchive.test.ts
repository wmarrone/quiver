import { gunzipSync, gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { emptyReportJson, extractPack, reportFrame } from './packArchive.js'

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
})
