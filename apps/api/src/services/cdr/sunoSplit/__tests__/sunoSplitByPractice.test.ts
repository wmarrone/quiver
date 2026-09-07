import { Readable } from 'node:stream'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { streamSplitSunoCsv } from '../sunoStreamSplit'

const PATIENT_HEADER =
  'practice_id,patient_id,patient_first_name,patient_updated_at'

function patientCsv(rows: string[]): string {
  return [PATIENT_HEADER, ...rows].join('\n') + '\n'
}

async function split(text: string, objectKey: string) {
  const dir = await mkdtemp(path.join(tmpdir(), 'suno-by-practice-'))
  return streamSplitSunoCsv({
    source: Readable.from(text),
    objectKey,
    tempDir: dir,
  })
}

describe('streamSplitSunoCsv (practice slices)', () => {
  it('copies the inbound header and original row text into each practice slice', async () => {
    const quoted = '1333,9,"Smith, Ann",2026-09-01 12:00:00'
    const other = '2001,10,Jones,2026-09-01 13:00:00'
    const out = await split(
      patientCsv([quoted, other]),
      'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
    )
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.result.headerRaw).toBe(PATIENT_HEADER)
    const slice = out.result.slices.find((s) => s.sunoPracticeId === '1333')
    expect(slice).toBeDefined()
    const written = await readFile(slice!.tempPath, 'utf8')
    const lines = written.trimEnd().split('\n')
    expect(lines[0]).toBe(PATIENT_HEADER)
    expect(lines[1]).toBe(quoted)
    expect(lines[1]).toContain('"Smith, Ann"')
    expect(slice!.minSourceUpdatedAt?.toISOString()).toBe('2026-09-01T12:00:00.000Z')
    expect(slice!.maxSourceUpdatedAt?.toISOString()).toBe('2026-09-01T12:00:00.000Z')
    const otherSlice = out.result.slices.find((s) => s.sunoPracticeId === '2001')
    expect(otherSlice!.minSourceUpdatedAt?.toISOString()).toBe('2026-09-01T13:00:00.000Z')
    expect(otherSlice!.maxSourceUpdatedAt?.toISOString()).toBe('2026-09-01T13:00:00.000Z')
  })

  it('does not write a file for empty practice_id', async () => {
    const out = await split(
      patientCsv([',9,Ann,2026-09-01 12:00:00', '1333,10,Bo,2026-09-01 13:00:00']),
      'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
    )
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.result.rowsUnassigned).toBe(1)
    expect(out.result.slices.map((s) => s.sunoPracticeId)).toEqual(['1333'])
  })

  it('splits hearing_aid on Title Case Practice Id and reads Updated At bounds', async () => {
    const header = 'Product Id,Patient Id,Hearing Aid,Practice Id,Updated At'
    const text = [header, '1,2,yes,1333,2026-09-01 12:00:00', '3,4,yes,2001,2026-09-01 13:00:00'].join('\n') + '\n'
    const out = await split(text, 'partners/suno/inbound/hearing_aid_report_09_02_2026_02_00_00.csv')
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.result.kind).toBe('hearing_aid')
    expect(out.result.deliveryId).toBe('2026_09_02_02_00_00')
    expect(out.result.slices.map((s) => s.sunoPracticeId).sort()).toEqual(['1333', '2001'])
    const slice = out.result.slices.find((s) => s.sunoPracticeId === '1333')
    expect(slice!.minSourceUpdatedAt?.toISOString()).toBe('2026-09-01T12:00:00.000Z')
    expect(slice!.maxSourceUpdatedAt?.toISOString()).toBe('2026-09-01T12:00:00.000Z')
  })

  it('counts an empty Practice Id as unassigned', async () => {
    const header = 'Product Id,Patient Id,Hearing Aid,Practice Id'
    const text = [header, '1,2,yes,', '3,4,yes,1333'].join('\n') + '\n'
    const out = await split(text, 'partners/suno/inbound/hearing_aid_report_09_02_2026_02_00_00.csv')
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.result.rowsUnassigned).toBe(1)
    expect(out.result.slices.map((s) => s.sunoPracticeId)).toEqual(['1333'])
  })

  it('fails kind_disagreement when hearing_aid is missing Practice Id', async () => {
    const text = ['Product Id,Patient Id,Hearing Aid', '1,2,yes'].join('\n') + '\n'
    const out = await split(text, 'partners/suno/inbound/hearing_aid_report_09_02_2026_02_00_00.csv')
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out.failure.reason).toBe('kind_disagreement')
    expect(out.failure.missingHeaders).toEqual(['Practice Id'])
  })

  it('fails incomplete (unclosed quote) with no success', async () => {
    const out = await split(
      `${PATIENT_HEADER}\n1333,9,"unterminated\n`,
      'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
    )
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out.failure.reason).toBe('incomplete')
  })

  it('fails when filename kind and headers disagree', async () => {
    const out = await split(
      patientCsv(['1333,9,Ann,2026-09-01 12:00:00']),
      'partners/suno/inbound/sale_report_09_02_2026_02_00_00.csv',
    )
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out.failure.reason).toBe('kind_disagreement')
  })

  it('fails kind_disagreement when bulk headers sit in a hearing aid_report name', async () => {
    const text = ['practice_id,sale_item_id', '1333,91'].join('\n') + '\n'
    const out = await split(
      text,
      'partners/suno/inbound/uploads/hearing aid/hearing aid_report_09_04_2026_04_02_40.csv',
    )
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out.failure.reason).toBe('kind_disagreement')
  })

  it('encodes a slash in the practice id so temp paths cannot collide', async () => {
    const out = await split(
      patientCsv(['a/b,9,Ann,2026-09-01 12:00:00', 'a_b,10,Bo,2026-09-01 13:00:00']),
      'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
    )
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.result.slices).toHaveLength(2)
    const paths = out.result.slices.map((s) => s.tempPath)
    expect(new Set(paths).size).toBe(2)
  })
})
