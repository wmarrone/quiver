import { Transform, type Readable } from 'node:stream'
import { parseSunoCsvRecord, type SunoCsvRecord } from './sunoCsvRecords'

export const SUNO_CSV_STREAM_MAX_RECORD_BYTES = 1024 * 1024

function destroySource(source: Readable): void {
  if (!source.destroyed) {
    source.destroy()
  }
}

export type SunoCsvCompletedRecords = {
  records: string[]
  leftover: string
  inQuotes: boolean
  sawCrlf: boolean
}

/**
 * Quote-aware record boundaries. A newline inside quotes is not a row.
 * Always rescan `text` from the start — do not carry quote state across calls.
 */
export function splitSunoCsvCompletedRecords(text: string): SunoCsvCompletedRecords {
  let inQuotes = false
  let sawCrlf = false
  let start = 0
  const records: string[] = []
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          i += 1
        } else {
          inQuotes = false
        }
      }
      continue
    }
    if (ch === '"') {
      inQuotes = true
      continue
    }
    if (ch === '\n') {
      const rawEnd = text[i - 1] === '\r' ? i - 1 : i
      if (text[i - 1] === '\r') sawCrlf = true
      records.push(text.slice(start, rawEnd))
      start = i + 1
    }
  }
  return {
    records,
    leftover: text.slice(start),
    inQuotes,
    sawCrlf,
  }
}

/**
 * Quote-aware CSV record reader. Yields one record at a time; leftover is only
 * the current incomplete record. Callers must not `readFile` the inbound object.
 */
export type SunoCsvRecordMeta = {
  newline: '\n' | '\r\n'
}

export async function consumeSunoCsvRecords(
  source: Readable,
  onRecord: (rec: SunoCsvRecord, meta: SunoCsvRecordMeta) => void | Promise<void>,
): Promise<{
  incomplete: boolean
  recordTooLarge: boolean
  newline: '\n' | '\r\n'
  recordCount: number
  maxLeftoverBytes: number
  bytesConsumed: number
}> {
  const decoder = new TextDecoder('utf-8')
  let leftover = ''
  let inQuotes = false
  let sawCrlf = false
  let recordCount = 0
  let maxLeftoverBytes = 0
  let bytesConsumed = 0

  const currentNewline = (): '\n' | '\r\n' => (sawCrlf ? '\r\n' : '\n')

  const leftoverTooLarge = (): boolean =>
    Buffer.byteLength(leftover, 'utf8') > SUNO_CSV_STREAM_MAX_RECORD_BYTES

  const processBuffer = async (): Promise<void> => {
    const split = splitSunoCsvCompletedRecords(leftover)
    leftover = split.leftover
    inQuotes = split.inQuotes
    if (split.sawCrlf) sawCrlf = true
    maxLeftoverBytes = Math.max(maxLeftoverBytes, Buffer.byteLength(leftover, 'utf8'))
    for (const raw of split.records) {
      await onRecord(parseSunoCsvRecord(raw), { newline: currentNewline() })
      recordCount += 1
    }
  }

  try {
    for await (const chunk of source) {
      const bytes = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : Buffer.from(chunk)
      bytesConsumed += bytes.length
      leftover += decoder.decode(bytes, { stream: true })
      await processBuffer()
      if (leftoverTooLarge()) {
        return {
          incomplete: false,
          recordTooLarge: true,
          newline: currentNewline(),
          recordCount,
          maxLeftoverBytes,
          bytesConsumed,
        }
      }
    }
    leftover += decoder.decode()
    await processBuffer()
    if (leftoverTooLarge()) {
      return {
        incomplete: false,
        recordTooLarge: true,
        newline: currentNewline(),
        recordCount,
        maxLeftoverBytes,
        bytesConsumed,
      }
    }

    const newline: '\n' | '\r\n' = sawCrlf ? '\r\n' : '\n'
    if (inQuotes || leftover.length > 0) {
      return {
        incomplete: true,
        recordTooLarge: false,
        newline,
        recordCount,
        maxLeftoverBytes,
        bytesConsumed,
      }
    }
    return {
      incomplete: false,
      recordTooLarge: false,
      newline,
      recordCount,
      maxLeftoverBytes,
      bytesConsumed,
    }
  } finally {
    destroySource(source)
  }
}

/** Pass-through Put counter. Same record boundaries as `consumeSunoCsvRecords`. */
export function countSunoCsvRecordsThrough(source: NodeJS.ReadableStream): {
  stream: Transform
  getCount: () => number
} {
  const decoder = new TextDecoder('utf-8')
  let leftover = ''
  let count = 0
  const transform = new Transform({
    transform(chunk, _enc, cb) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      leftover += decoder.decode(buf, { stream: true })
      const split = splitSunoCsvCompletedRecords(leftover)
      leftover = split.leftover
      count += split.records.length
      cb(null, chunk)
    },
    flush(cb) {
      leftover += decoder.decode()
      const split = splitSunoCsvCompletedRecords(leftover)
      leftover = split.leftover
      count += split.records.length
      cb()
    },
  })
  source.pipe(transform)
  return { stream: transform, getCount: () => count }
}
