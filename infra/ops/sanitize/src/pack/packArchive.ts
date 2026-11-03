import { Transform, type TransformCallback } from 'node:stream'

const MAGIC = Buffer.from('quiver-pack/1\n')
const REPORT_NAME = Buffer.from('name edge-case-report.json\n')
const DUMP_NAME = Buffer.from('name dump.sql\n')
const HEADER_CAP = 8_000_000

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

/** Byte index where dump.sql starts. Null while the header is still arriving. */
export function sqlStart(buf: Buffer): number | null {
  if (buf.length < MAGIC.length || !buf.subarray(0, MAGIC.length).equals(MAGIC)) return null
  let cursor = MAGIC.length
  if (buf.length < cursor + REPORT_NAME.length) return null
  if (!buf.subarray(cursor, cursor + REPORT_NAME.length).equals(REPORT_NAME)) {
    throw new Error('pack is missing edge-case-report.json')
  }
  cursor += REPORT_NAME.length
  const newline = buf.indexOf(0x0a, cursor)
  if (newline < 0) return null
  const length = Number(buf.subarray(cursor, newline).toString('utf8'))
  if (!Number.isInteger(length) || length < 0) throw new Error('pack report length is missing')
  cursor = newline + 1 + length
  if (buf.length < cursor + DUMP_NAME.length) return null
  if (!buf.subarray(cursor, cursor + DUMP_NAME.length).equals(DUMP_NAME)) {
    throw new Error('pack is missing dump.sql')
  }
  return cursor + DUMP_NAME.length
}

/** Pass dump.sql through. An old pack with no magic is the SQL itself. */
export function sqlMember(): Transform {
  return new SqlMember()
}

class SqlMember extends Transform {
  private pending: Buffer[] = []
  private pendingBytes = 0
  private passthrough = false

  override _transform(chunk: Buffer, _encoding: BufferEncoding, done: TransformCallback): void {
    if (this.passthrough) {
      done(null, chunk)
      return
    }
    this.pending.push(chunk)
    this.pendingBytes += chunk.length
    const buffered = Buffer.concat(this.pending)
    if (buffered.length >= MAGIC.length && !buffered.subarray(0, MAGIC.length).equals(MAGIC)) {
      this.release(buffered, 0, done)
      return
    }
    if (this.pendingBytes > HEADER_CAP) {
      done(new Error('pack report is too large'))
      return
    }
    let start: number | null
    try {
      start = sqlStart(buffered)
    } catch (err) {
      done(err instanceof Error ? err : new Error('pack is unreadable'))
      return
    }
    if (start === null) {
      done()
      return
    }
    this.release(buffered, start, done)
  }

  override _flush(done: TransformCallback): void {
    if (this.passthrough) {
      done()
      return
    }
    const buffered = Buffer.concat(this.pending)
    if (buffered.length < MAGIC.length || !buffered.subarray(0, MAGIC.length).equals(MAGIC)) {
      done(null, buffered)
      return
    }
    done(new Error('pack is missing dump.sql'))
  }

  private release(buffered: Buffer, start: number, done: TransformCallback): void {
    this.passthrough = true
    this.pending = []
    this.pendingBytes = 0
    done(null, buffered.subarray(start))
  }
}
