const MAGIC = Buffer.from('quiver-pack/1\n')
const REPORT_NAME = Buffer.from('name edge-case-report.json\n')
const DUMP_NAME = Buffer.from('name dump.sql\n')

/** Prefix that names the report, then names dump.sql. The SQL bytes follow and are not buffered. */
export function reportFrame(reportJson: string): Buffer {
  const body = Buffer.from(reportJson, 'utf8')
  const length = Buffer.from(`${body.length}\n`)
  return Buffer.concat([MAGIC, REPORT_NAME, length, body, DUMP_NAME])
}

export function emptyReportJson(): string {
  return JSON.stringify({ columns: [] })
}

/**
 * Split a gunzipped pack into the two named members. A pack from before the report
 * member has no magic and is returned as dump.sql with an empty report.
 */
export function extractPack(gunzipped: Buffer): { report: string; sql: Buffer } {
  if (!gunzipped.subarray(0, MAGIC.length).equals(MAGIC)) {
    return { report: emptyReportJson(), sql: gunzipped }
  }
  let cursor = MAGIC.length
  if (!gunzipped.subarray(cursor, cursor + REPORT_NAME.length).equals(REPORT_NAME)) {
    throw new Error('pack is missing edge-case-report.json')
  }
  cursor += REPORT_NAME.length
  const newline = gunzipped.indexOf(0x0a, cursor)
  if (newline < 0) throw new Error('pack report length is missing')
  const length = Number(gunzipped.subarray(cursor, newline).toString('utf8'))
  if (!Number.isInteger(length) || length < 0) throw new Error('pack report length is missing')
  cursor = newline + 1
  const report = gunzipped.subarray(cursor, cursor + length).toString('utf8')
  cursor += length
  if (!gunzipped.subarray(cursor, cursor + DUMP_NAME.length).equals(DUMP_NAME)) {
    throw new Error('pack is missing dump.sql')
  }
  return { report, sql: gunzipped.subarray(cursor + DUMP_NAME.length) }
}
