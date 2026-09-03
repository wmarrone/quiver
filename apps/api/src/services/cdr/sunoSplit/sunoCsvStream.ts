import type { Readable } from 'node:stream'
import { parseSunoCsvRecord, type SunoCsvRecord } from './sunoCsvRecords'

export const SUNO_CSV_STREAM_MAX_RECORD_BYTES = 1024 * 1024

function destroySource(source: Readable): void {
  if (!source.destroyed) {
    source.destroy()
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

  const flushRecord = async (raw: string): Promise<void> => {
    await onRecord(parseSunoCsvRecord(raw), { newline: currentNewline() })
    recordCount += 1
  }

  const leftoverTooLarge = (): boolean =>
    Buffer.byteLength(leftover, 'utf8') > SUNO_CSV_STREAM_MAX_RECORD_BYTES

  const processBuffer = async (): Promise<void> => {
    // Leftover is always re-scanned from the start; do not carry quote state
    // from a previous pass or an opening quote is treated as a closer.
    inQuotes = false
    let start = 0
    for (let i = 0; i < leftover.length; i++) {
      const ch = leftover[i]!
      if (inQuotes) {
        if (ch === '"') {
          if (leftover[i + 1] === '"') {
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
        const rawEnd = leftover[i - 1] === '\r' ? i - 1 : i
        if (leftover[i - 1] === '\r') sawCrlf = true
        await flushRecord(leftover.slice(start, rawEnd))
        start = i + 1
      }
    }
    leftover = leftover.slice(start)
    maxLeftoverBytes = Math.max(maxLeftoverBytes, Buffer.byteLength(leftover, 'utf8'))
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
