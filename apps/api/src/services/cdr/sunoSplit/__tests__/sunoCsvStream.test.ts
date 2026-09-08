import { Readable } from 'node:stream'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import {
  consumeSunoCsvRecords,
  countSunoCsvRecordsThrough,
  splitSunoCsvCompletedRecords,
} from '../sunoCsvStream'
import { streamSplitSunoCsv } from '../sunoStreamSplit'
import { mkdtemp, readFile as readTmp } from 'node:fs/promises'
import { tmpdir } from 'node:os'

function chunkedBytes(text: string, size: number): Readable {
  const buf = Buffer.from(text, 'utf8')
  const parts: Buffer[] = []
  for (let i = 0; i < buf.length; i += size) {
    parts.push(buf.subarray(i, i + size))
  }
  return Readable.from(parts)
}

describe('consumeSunoCsvRecords', () => {
  it('does not hold the whole inbound buffer — leftover after each chunk is one record', async () => {
    const header = 'practice_id,patient_id'
    const rows = Array.from({ length: 200 }, (_, i) => `1,${i}`)
    const text = [header, ...rows].join('\n') + '\n'
    const source = chunkedBytes(text, 17)
    const out = await consumeSunoCsvRecords(source, () => undefined)
    expect(out.incomplete).toBe(false)
    expect(out.recordCount).toBe(201)
    expect(out.maxLeftoverBytes).toBeLessThan(80)
    expect(out.bytesConsumed).toBe(Buffer.byteLength(text, 'utf8'))
    expect(out.recordTooLarge).toBe(false)
  })

  it('reassembles a UTF-8 character split across chunks', async () => {
    const text = 'practice_id,patient_id,name\n1,2,café\n'
    const buf = Buffer.from(text, 'utf8')
    const eAcute = buf.indexOf(Buffer.from('é', 'utf8'))
    expect(eAcute).toBeGreaterThan(0)
    const source = Readable.from([buf.subarray(0, eAcute + 1), buf.subarray(eAcute + 1)])
    const records: string[] = []
    const out = await consumeSunoCsvRecords(source, (rec) => {
      records.push(rec.raw)
    })
    expect(out.incomplete).toBe(false)
    expect(records[1]).toBe('1,2,café')
  })

  it('treats a file ending in LF or CRLF as complete', async () => {
    const lf = 'practice_id,patient_id\n1333,9\n'
    const crlf = 'practice_id,patient_id\r\n1333,9\r\n'
    for (const text of [lf, crlf]) {
      const out = await consumeSunoCsvRecords(Readable.from(text), () => undefined)
      expect(out.incomplete).toBe(false)
      expect(out.recordCount).toBe(2)
      expect(out.recordTooLarge).toBe(false)
    }
  })

  it('treats a newline inside quotes as one record', async () => {
    const text = 'practice_id,note\n1333,"line1\nline2"\n'
    const split = splitSunoCsvCompletedRecords(text)
    expect(split.records).toEqual(['practice_id,note', '1333,"line1\nline2"'])
    expect(split.leftover).toBe('')
    const out = await consumeSunoCsvRecords(Readable.from(text), () => undefined)
    expect(out.incomplete).toBe(false)
    expect(out.recordCount).toBe(2)
    const { stream, getCount } = countSunoCsvRecordsThrough(Readable.from(text))
    for await (const _chunk of stream) {
      /* drain */
    }
    expect(getCount()).toBe(out.recordCount)
  })

  it('treats a last record without a trailing newline as incomplete', async () => {
    const text = 'practice_id,patient_id\n1333,9'
    const out = await consumeSunoCsvRecords(Readable.from(text), () => undefined)
    expect(out.incomplete).toBe(true)
    expect(out.recordCount).toBe(1)
    expect(out.recordTooLarge).toBe(false)
  })

  it('fails the job source contract if suno-split run.ts readFile-s the inbound object', async () => {
    const src = await readFile(path.join(process.cwd(), 'src/jobs/suno-split/run.ts'), 'utf8')
    expect(src).not.toMatch(/readFile(?:Sync)?\(/)
    expect(src).not.toMatch(/transformToByteArray/)
    expect(src).not.toMatch(/transformToString/)
  })
})

describe('streamSplitSunoCsv', () => {
  it('writes a practice file whose lines equal inbound header + that practice\'s raw rows', async () => {
    const header = 'practice_id,patient_id,note'
    const row = '1333,9,"Smith, Ann"'
    const text = `${header}\n${row}\n`
    const dir = await mkdtemp(path.join(tmpdir(), 'suno-stream-'))
    const split = await streamSplitSunoCsv({
      source: Readable.from(text),
      objectKey: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
      tempDir: dir,
    })
    expect(split.ok).toBe(true)
    if (!split.ok) return
    expect(split.result.slices).toHaveLength(1)
    const written = await readTmp(split.result.slices[0]!.tempPath, 'utf8')
    const lines = written.trimEnd().split('\n')
    expect(lines[0]).toBe(header)
    expect(lines[1]).toBe(row)
    expect(split.result.slices[0]!.sunoPracticeId).toBe('1333')
  })

  it('fails byte_mismatch when contentLength does not match bytes consumed', async () => {
    const text = 'practice_id,patient_id\n1333,9\n'
    const dir = await mkdtemp(path.join(tmpdir(), 'suno-bytes-'))
    const split = await streamSplitSunoCsv({
      source: Readable.from(text),
      objectKey: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
      tempDir: dir,
      contentLength: Buffer.byteLength(text) + 50,
    })
    expect(split.ok).toBe(false)
    if (split.ok) return
    expect(split.failure.reason).toBe('byte_mismatch')
  })

  it('reopens LRU-evicted slices and writes the header once', async () => {
    const header = 'practice_id,patient_id'
    const rows = ['1,a', '2,b', '3,c', '1,d']
    const text = [header, ...rows].join('\n') + '\n'
    const dir = await mkdtemp(path.join(tmpdir(), 'suno-lru-'))
    const split = await streamSplitSunoCsv({
      source: Readable.from(text),
      objectKey: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
      tempDir: dir,
      maxOpenSlices: 2,
    })
    expect(split.ok).toBe(true)
    if (!split.ok) return
    expect(split.result.slices).toHaveLength(3)
    const one = split.result.slices.find((s) => s.sunoPracticeId === '1')
    expect(one?.rowCount).toBe(2)
    const written = await readTmp(one!.tempPath, 'utf8')
    const lines = written.trimEnd().split('\n')
    expect(lines[0]).toBe(header)
    expect(lines.filter((l) => l === header)).toHaveLength(1)
    expect(lines.slice(1)).toEqual(['1,a', '1,d'])
  })

  it('surfaces a latched write error instead of crashing', async () => {
    const { mkdir } = await import('node:fs/promises')
    const dir = await mkdtemp(path.join(tmpdir(), 'suno-err-'))
    await mkdir(path.join(dir, '1333.csv'))
    await expect(
      streamSplitSunoCsv({
        source: Readable.from('practice_id,patient_id\n1333,9\n'),
        objectKey: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
        tempDir: dir,
      }),
    ).rejects.toThrow()
  })

  it('destroys the source stream when kind_disagreement fails on the header', async () => {
    const rows = Array.from({ length: 2000 }, (_, i) => `1333,${i}`).join('\n')
    const text = `practice_id,appointment_id\n${rows}\n`
    const source = Readable.from(text)
    const dir = await mkdtemp(path.join(tmpdir(), 'suno-destroy-'))
    const split = await streamSplitSunoCsv({
      source,
      objectKey: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
      tempDir: dir,
    })
    expect(split.ok).toBe(false)
    if (split.ok) return
    expect(split.failure.reason).toBe('kind_disagreement')
    expect(source.destroyed).toBe(true)
  })

  it('fails incomplete when the last data row has no trailing newline', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'suno-nonewline-'))
    const split = await streamSplitSunoCsv({
      source: Readable.from('practice_id,patient_id\n1333,9'),
      objectKey: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
      tempDir: dir,
    })
    expect(split.ok).toBe(false)
    if (split.ok) return
    expect(split.failure.reason).toBe('incomplete')
  })

  it('fails incomplete when truncated mid-field without quotes', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'suno-midfield-'))
    const split = await streamSplitSunoCsv({
      source: Readable.from('practice_id,patient_id,patient_updated_at\n1333,9,2026-09-0'),
      objectKey: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
      tempDir: dir,
    })
    expect(split.ok).toBe(false)
    if (split.ok) return
    expect(split.failure.reason).toBe('incomplete')
  })

  it('treats a header-only file with a trailing newline as complete', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'suno-empty-'))
    const split = await streamSplitSunoCsv({
      source: Readable.from('practice_id,patient_id\n'),
      objectKey: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
      tempDir: dir,
    })
    expect(split.ok).toBe(true)
    if (!split.ok) return
    expect(split.result.rowCount).toBe(0)
    expect(split.result.slices).toEqual([])
    expect(split.result.headerRaw).toBe('practice_id,patient_id')
    expect(split.result.newline).toBe('\n')
  })

  it('treats a header-only file with a trailing CRLF as complete and records the terminator', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'suno-empty-crlf-'))
    const split = await streamSplitSunoCsv({
      source: Readable.from('practice_id,patient_id\r\n'),
      objectKey: 'partners/suno/inbound/patient_report_09_08_2026_04_01_56.csv',
      tempDir: dir,
    })
    expect(split.ok).toBe(true)
    if (!split.ok) return
    expect(split.result.rowCount).toBe(0)
    expect(split.result.slices).toEqual([])
    expect(split.result.headerRaw).toBe('practice_id,patient_id')
    expect(split.result.newline).toBe('\r\n')
  })
})
