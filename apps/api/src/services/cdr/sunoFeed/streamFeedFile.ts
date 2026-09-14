import type { Readable } from 'node:stream'
import { missingRequiredHeaders, type SunoFeedKind } from '@quiver/types'
import { consumeSunoCsvRecords } from '../sunoSplit/sunoCsvStream'

export type FeedRowHandler = (opts: {
  dataRowIndex: number
  headers: string[]
  fields: string[]
}) => Promise<'applied' | 'deferred' | 'error' | 'unattached' | 'skipped'>

export async function streamFeedDataRows(opts: {
  body: Readable
  kind: SunoFeedKind
  resumeAfterRow: number | null
  onRow: FeedRowHandler
  shouldStop: () => boolean
}): Promise<{
  reachedEof: boolean
  lastProcessedRow: number | null
  applied: number
  deferred: number
  rowErrors: number
  unattached: number
  skipped: number
  headerError: string | null
}> {
  let headers: string[] | null = null
  let dataRowIndex = -1
  let lastProcessedRow: number | null = opts.resumeAfterRow
  let applied = 0
  let deferred = 0
  let rowErrors = 0
  let unattached = 0
  let skipped = 0
  let headerError: string | null = null
  let stoppedEarly = false

  const consumed = await consumeSunoCsvRecords(opts.body, async (rec) => {
    if (stoppedEarly || headerError != null) return
    if (headers == null) {
      headers = rec.fields.map((h) => h.trim())
      const missing = missingRequiredHeaders(opts.kind, headers)
      if (missing.length > 0) {
        headerError = `missing headers: ${missing.join(',')}`
      }
      return
    }
    dataRowIndex += 1
    if (opts.resumeAfterRow != null && dataRowIndex <= opts.resumeAfterRow) {
      return
    }
    if (opts.shouldStop()) {
      stoppedEarly = true
      return
    }
    const outcome = await opts.onRow({ dataRowIndex, headers, fields: rec.fields })
    lastProcessedRow = dataRowIndex
    if (outcome === 'applied') applied += 1
    else if (outcome === 'deferred') deferred += 1
    else if (outcome === 'error') rowErrors += 1
    else if (outcome === 'unattached') unattached += 1
    else skipped += 1
  })

  const reachedEof =
    !stoppedEarly && !consumed.incomplete && !consumed.recordTooLarge && headerError == null
  return {
    reachedEof,
    lastProcessedRow,
    applied,
    deferred,
    rowErrors,
    unattached,
    skipped,
    headerError,
  }
}

export function rawRowObject(headers: readonly string[], fields: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {}
  headers.forEach((h, i) => {
    out[h] = fields[i] ?? ''
  })
  return out
}
