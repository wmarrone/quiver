import { createWriteStream } from 'node:fs'
import { unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createReadStream } from 'node:fs'
import { SAGE_OUTBOUND_PREFIX, SUNO_ARCHIVE_PREFIX, SUNO_SPLIT_PREFIX } from '@quiver/types'
import { consumeSunoCsvRecords } from '../sunoSplit/sunoCsvStream'
import { isGoneS3Error } from '../sunoSplit/sunoSplitS3'
import type { SunoSplitObjectStore } from '../sunoSplit/sunoSplitPorts'

export function assertSplitGetKey(key: string): void {
  if (key.startsWith(SUNO_ARCHIVE_PREFIX)) {
    throw new Error(`sage-publish: refuse Get of archive key=${key}`)
  }
  if (!key.startsWith(SUNO_SPLIT_PREFIX)) {
    throw new Error(`sage-publish: Get is split-prefix only key=${key}`)
  }
}

export function assertSageOutboundPut(key: string): void {
  if (!key.startsWith(SAGE_OUTBOUND_PREFIX)) {
    throw new Error(`sage-publish: Put is outbound-prefix only key=${key}`)
  }
}

export class SageHeaderMismatchError extends Error {
  constructor(key: string) {
    super(`sage-publish: header mismatch key=${key}`)
    this.name = 'SageHeaderMismatchError'
  }
}

export class SageSplitGoneError extends Error {
  constructor(key: string) {
    super(`sage-publish: split object gone key=${key}`)
    this.name = 'SageSplitGoneError'
  }
}

export function isGoneSplitObject(err: unknown): boolean {
  if (err instanceof SageSplitGoneError) return true
  if (isGoneS3Error(err)) return true
  if (err != null && typeof err === 'object' && 'code' in err) {
    return String((err as { code: unknown }).code) === 'ENOENT'
  }
  return false
}

export type SageConcatResult = {
  rowCount: number
  tempPath: string
  bytes: number
}

/**
 * First file: header once + raw data lines. Later files: skip header after
 * comparing it to the first. Raw-line copies — no re-serialize.
 */
export async function concatPracticeSlices(opts: {
  store: Pick<SunoSplitObjectStore, 'getObjectStreamByKey'>
  splitKeys: readonly string[]
}): Promise<SageConcatResult> {
  if (opts.splitKeys.length === 0) {
    throw new Error('sage-publish: concat called with no split keys')
  }
  const tempPath = path.join(
    tmpdir(),
    `sage-publish-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.csv`,
  )
  const out = createWriteStream(tempPath)
  let header: string | null = null
  let newline: '\n' | '\r\n' = '\n'
  let rowCount = 0
  let bytes = 0

  const writeLine = async (raw: string): Promise<void> => {
    const line = `${raw}${newline}`
    bytes += Buffer.byteLength(line, 'utf8')
    await new Promise<void>((resolve, reject) => {
      out.write(line, (err) => {
        if (err != null) reject(err)
        else resolve()
      })
    })
  }

  try {
    for (const key of opts.splitKeys) {
      assertSplitGetKey(key)
      let got
      try {
        got = await opts.store.getObjectStreamByKey(key)
      } catch (err) {
        if (isGoneSplitObject(err)) {
          throw new SageSplitGoneError(key)
        }
        throw err
      }
      let first = true
      const consumed = await consumeSunoCsvRecords(got.body, async (rec, meta) => {
        newline = meta.newline
        if (first) {
          first = false
          if (header == null) {
            header = rec.raw
            await writeLine(rec.raw)
            return
          }
          if (rec.raw !== header) {
            throw new SageHeaderMismatchError(key)
          }
          return
        }
        await writeLine(rec.raw)
        rowCount += 1
      })
      if (consumed.incomplete || consumed.recordTooLarge) {
        throw new Error(
          `sage-publish: incomplete split key=${key} incomplete=${consumed.incomplete} tooLarge=${consumed.recordTooLarge}`,
        )
      }
    }
    await new Promise<void>((resolve, reject) => {
      out.end((err: NodeJS.ErrnoException | null | undefined) => {
        if (err != null) reject(err)
        else resolve()
      })
    })
    if (header == null) {
      await unlink(tempPath).catch(() => undefined)
      throw new Error('sage-publish: no header in first practice slice')
    }
    return { rowCount, tempPath, bytes }
  } catch (err) {
    out.destroy()
    await unlink(tempPath).catch(() => undefined)
    throw err
  }
}

export async function putConcatenatedOutbound(opts: {
  store: Pick<SunoSplitObjectStore, 'putObject'>
  outboundKey: string
  tempPath: string
  bytes: number
}): Promise<void> {
  assertSageOutboundPut(opts.outboundKey)
  await opts.store.putObject(opts.outboundKey, createReadStream(opts.tempPath), opts.bytes)
}
