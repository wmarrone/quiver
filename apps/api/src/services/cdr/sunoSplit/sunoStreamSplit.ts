import { createWriteStream, type WriteStream } from 'node:fs'
import { mkdir, unlink } from 'node:fs/promises'
import path from 'node:path'
import { finished } from 'node:stream/promises'
import type { Readable } from 'node:stream'
import {
  encodeSunoPracticeIdSegment,
  inboundRowCountOk,
  normalizeSunoHeaderName,
  parseSunoVendorFilename,
  resolveSunoInboundKind,
  type SunoFeedKind,
} from '@quiver/types'
import { consumeSunoCsvRecords } from './sunoCsvStream'

export const SUNO_SPLIT_MAX_OPEN_SLICES = 512
export const SUNO_SPLIT_MAX_PRACTICES = 4096
const SLICE_BUFFER_BYTES = 256 * 1024

export class SunoTooManyPracticesError extends Error {
  constructor() {
    super(`suno-split: more than ${SUNO_SPLIT_MAX_PRACTICES} practices in one inbound file`)
    this.name = 'SunoTooManyPracticesError'
  }
}

export type SunoSplitFailure = {
  reason:
    | 'unknown_kind'
    | 'kind_disagreement'
    | 'incomplete'
    | 'byte_mismatch'
    | 'record_too_large'
    | 'too_many_practices'
  headerKind: SunoFeedKind | null
  filenameKind: SunoFeedKind | null
  missingHeaders: string[]
}

export type StreamedPracticeSlice = {
  sunoPracticeId: string
  tempPath: string
  rowCount: number
  bytesWritten: number
  minSourceUpdatedAt: Date | null
  maxSourceUpdatedAt: Date | null
}

export type StreamSplitResult = {
  kind: SunoFeedKind
  deliveryId: string | null
  headerRaw: string
  newline: '\n' | '\r\n'
  slices: StreamedPracticeSlice[]
  rowCount: number
  rowsUnassigned: number
  rowsMalformed: number
  parked: boolean
  countOk: boolean
}

function parseUtcInstant(value: string): Date | null {
  const trimmed = value.replace(/\r/g, '').trim()
  if (trimmed.length === 0) return null
  const d = new Date(trimmed.endsWith('Z') || trimmed.includes('+') ? trimmed : `${trimmed}Z`)
  return Number.isNaN(d.getTime()) ? null : d
}

function updateBounds(slice: StreamedPracticeSlice, instant: Date | null): void {
  if (instant == null) return
  if (slice.minSourceUpdatedAt == null || instant < slice.minSourceUpdatedAt) {
    slice.minSourceUpdatedAt = instant
  }
  if (slice.maxSourceUpdatedAt == null || instant > slice.maxSourceUpdatedAt) {
    slice.maxSourceUpdatedAt = instant
  }
}

type OpenSlice = StreamedPracticeSlice & {
  stream: WriteStream | null
  open: boolean
  buffer: string
  chain: Promise<void>
  latched: Error | null
}

function createSlice(tempDir: string, practiceId: string): OpenSlice {
  return {
    sunoPracticeId: practiceId,
    tempPath: path.join(tempDir, `${encodeSunoPracticeIdSegment(practiceId)}.csv`),
    rowCount: 0,
    bytesWritten: 0,
    minSourceUpdatedAt: null,
    maxSourceUpdatedAt: null,
    stream: null,
    open: false,
    buffer: '',
    chain: Promise.resolve(),
    latched: null,
  }
}

function attachStream(slice: OpenSlice, append: boolean): void {
  const stream = createWriteStream(slice.tempPath, {
    encoding: 'utf8',
    flags: append ? 'a' : 'w',
  })
  stream.on('error', (err) => {
    slice.latched = slice.latched ?? err
  })
  slice.stream = stream
  slice.open = true
}

function flushSlice(slice: OpenSlice): Promise<void> {
  if (slice.buffer.length === 0) return slice.chain
  const chunk = slice.buffer
  slice.buffer = ''
  const byteLen = Buffer.byteLength(chunk, 'utf8')
  slice.chain = slice.chain.then(
    () =>
      new Promise<void>((resolve, reject) => {
        if (slice.latched != null) {
          reject(slice.latched)
          return
        }
        if (slice.stream == null) {
          reject(new Error('suno-split: slice stream is closed'))
          return
        }
        slice.stream.write(chunk, (err) => {
          if (err != null) {
            slice.latched = slice.latched ?? err
            reject(err)
            return
          }
          slice.bytesWritten += byteLen
          resolve()
        })
      }),
  )
  return slice.chain
}

function writeSlice(slice: OpenSlice, chunk: string): Promise<void> {
  slice.buffer += chunk
  if (Buffer.byteLength(slice.buffer, 'utf8') >= SLICE_BUFFER_BYTES) {
    return flushSlice(slice)
  }
  return slice.chain
}

async function closeSlice(slice: OpenSlice): Promise<void> {
  await flushSlice(slice)
  if (slice.latched != null) throw slice.latched
  if (slice.stream != null) {
    const stream = slice.stream
    slice.stream = null
    slice.open = false
    stream.end()
    await finished(stream)
  }
  if (slice.latched != null) throw slice.latched
}

class SliceSet {
  private readonly slices = new Map<string, OpenSlice>()
  private lru: string[] = []

  constructor(
    private readonly tempDir: string,
    private readonly headerRaw: string,
    private readonly newline: '\n' | '\r\n',
    private readonly maxOpen: number,
    private readonly maxPractices: number,
  ) {}

  async writeRow(practiceId: string, rawLine: string): Promise<OpenSlice> {
    const slice = await this.ensureOpen(practiceId)
    await writeSlice(slice, rawLine + this.newline)
    slice.rowCount += 1
    return slice
  }

  async closeAll(): Promise<void> {
    for (const slice of this.slices.values()) {
      await closeSlice(slice)
    }
  }

  async unlinkAll(): Promise<void> {
    for (const slice of this.slices.values()) {
      await unlink(slice.tempPath).catch(() => undefined)
    }
  }

  snapshot(): StreamedPracticeSlice[] {
    return [...this.slices.values()].map((s) => ({
      sunoPracticeId: s.sunoPracticeId,
      tempPath: s.tempPath,
      rowCount: s.rowCount,
      bytesWritten: s.bytesWritten,
      minSourceUpdatedAt: s.minSourceUpdatedAt,
      maxSourceUpdatedAt: s.maxSourceUpdatedAt,
    }))
  }

  private touch(practiceId: string): void {
    this.lru = this.lru.filter((id) => id !== practiceId)
    this.lru.push(practiceId)
  }

  private openCount(): number {
    let n = 0
    for (const slice of this.slices.values()) {
      if (slice.open) n += 1
    }
    return n
  }

  private async evictOldestOpen(): Promise<void> {
    const victimId = this.lru.find((id) => this.slices.get(id)?.open === true)
    if (victimId == null) return
    const victim = this.slices.get(victimId)
    if (victim == null) return
    await closeSlice(victim)
  }

  private async ensureOpen(practiceId: string): Promise<OpenSlice> {
    let slice = this.slices.get(practiceId)
    if (slice == null) {
      if (this.slices.size >= this.maxPractices) {
        throw new SunoTooManyPracticesError()
      }
      if (this.openCount() >= this.maxOpen) {
        await this.evictOldestOpen()
      }
      slice = createSlice(this.tempDir, practiceId)
      attachStream(slice, false)
      this.slices.set(practiceId, slice)
      this.touch(practiceId)
      await writeSlice(slice, this.headerRaw + this.newline)
      return slice
    }
    if (!slice.open) {
      if (this.openCount() >= this.maxOpen) {
        await this.evictOldestOpen()
      }
      attachStream(slice, true)
    }
    this.touch(practiceId)
    return slice
  }
}

export async function streamSplitSunoCsv(opts: {
  source: Readable
  objectKey: string
  tempDir: string
  contentLength?: number | null
  maxOpenSlices?: number
  maxPractices?: number
}): Promise<{ ok: true; result: StreamSplitResult } | { ok: false; failure: SunoSplitFailure }> {
  await mkdir(opts.tempDir, { recursive: true })
  const { filenameKind, deliveryId } = parseSunoVendorFilename(opts.objectKey)
  const fail = (
    reason: SunoSplitFailure['reason'],
    extra?: { headerKind?: SunoFeedKind | null; missingHeaders?: string[] },
  ): { ok: false; failure: SunoSplitFailure } => ({
    ok: false,
    failure: {
      reason,
      headerKind: extra?.headerKind ?? null,
      filenameKind,
      missingHeaders: extra?.missingHeaders ?? [],
    },
  })

  let headerKind: SunoFeedKind | null = null
  let headerRaw = ''
  let newline: '\n' | '\r\n' = '\n'
  let practiceIdx = -1
  let updatedIdx = -1
  let rowCount = 0
  let rowsUnassigned = 0
  let rowsMalformed = 0
  let parked = false
  let first = true
  let kindResolved = false
  const holder: { slices: SliceSet | null } = { slices: null }
  const maxOpen = opts.maxOpenSlices ?? SUNO_SPLIT_MAX_OPEN_SLICES
  const maxPractices = opts.maxPractices ?? SUNO_SPLIT_MAX_PRACTICES

  try {
    const outcome = await consumeSunoCsvRecords(opts.source, async (rec, meta) => {
      newline = meta.newline
      if (first) {
        first = false
        headerRaw = rec.raw
        const names = rec.fields.map((f) => normalizeSunoHeaderName(f))
        const resolved = resolveSunoInboundKind({ filenameKind, headerNames: names })
        if (!resolved.ok) {
          headerKind = null
          kindResolved = true
          throw Object.assign(new Error(resolved.reason), {
            sunoFailure: fail(resolved.reason, { missingHeaders: resolved.missingHeaders }),
          })
        }
        headerKind = resolved.kind
        kindResolved = true
        if (headerKind === 'hearing_aid') {
          parked = true
          return
        }
        practiceIdx = names.findIndex((n) => n === 'practice_id')
        updatedIdx = names.findIndex((n) => n.toLowerCase().endsWith('updated_at'))
        holder.slices = new SliceSet(opts.tempDir, headerRaw, newline, maxOpen, maxPractices)
        return
      }
      if (headerKind == null || parked) {
        if (parked) rowCount += 1
        return
      }
      rowCount += 1
      if (practiceIdx < 0 || rec.fields.length <= practiceIdx) {
        rowsMalformed += 1
        return
      }
      const practiceId = normalizeSunoHeaderName(rec.fields[practiceIdx] ?? '')
      if (practiceId.length === 0) {
        rowsUnassigned += 1
        return
      }
      const slice = await holder.slices!.writeRow(practiceId, rec.raw)
      if (updatedIdx >= 0 && rec.fields[updatedIdx] != null) {
        updateBounds(slice, parseUtcInstant(rec.fields[updatedIdx]!))
      }
    })

    newline = outcome.newline

    if (outcome.recordTooLarge) {
      if (holder.slices != null) {
        await holder.slices.closeAll()
        await holder.slices.unlinkAll()
      }
      return fail('record_too_large', { headerKind })
    }
    if (opts.contentLength != null && outcome.bytesConsumed !== opts.contentLength) {
      if (holder.slices != null) {
        await holder.slices.closeAll()
        await holder.slices.unlinkAll()
      }
      return fail('byte_mismatch', { headerKind })
    }
    if (outcome.incomplete) {
      if (holder.slices != null) {
        await holder.slices.closeAll()
        await holder.slices.unlinkAll()
      }
      return fail('incomplete', { headerKind })
    }
    if (!kindResolved && headerKind == null) {
      if (holder.slices != null) {
        await holder.slices.closeAll()
        await holder.slices.unlinkAll()
      }
      return fail('unknown_kind')
    }

    if (holder.slices != null) await holder.slices.closeAll()

    if (parked && headerKind != null) {
      return {
        ok: true,
        result: {
          kind: headerKind,
          deliveryId,
          headerRaw,
          newline,
          slices: [],
          rowCount,
          rowsUnassigned: 0,
          rowsMalformed: 0,
          parked: true,
          countOk: true,
        },
      }
    }

    const closed = holder.slices?.snapshot() ?? []
    const assigned = closed.reduce((n, s) => n + s.rowCount, 0)
    return {
      ok: true,
      result: {
        kind: headerKind!,
        deliveryId,
        headerRaw,
        newline,
        slices: closed,
        rowCount,
        rowsUnassigned,
        rowsMalformed,
        parked: false,
        countOk: inboundRowCountOk({
          rowCount,
          assigned,
          rowsUnassigned,
          rowsMalformed,
        }),
      },
    }
  } catch (err) {
    if (holder.slices != null) {
      await holder.slices.closeAll().catch(() => undefined)
      await holder.slices.unlinkAll()
    }
    if (err instanceof SunoTooManyPracticesError) {
      return fail('too_many_practices', { headerKind })
    }
    const tagged = err as { sunoFailure?: { ok: false; failure: SunoSplitFailure } }
    if (tagged.sunoFailure != null) return tagged.sunoFailure
    throw err
  }
}
