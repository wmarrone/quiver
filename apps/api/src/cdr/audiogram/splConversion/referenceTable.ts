import { createHash, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import {
  audgBoundedTokenSchema,
  audgConversionEditionSchema,
  type AudgConversionEdition,
  type AudgTransducer,
} from '@quiver/types'
import { getAudgReferenceTablePath } from '../../../config/env'

/**
 * Closed clinical audiometric frequency set (Hz) accepted in a conversion table.
 * Rejects zero, negative, non-finite, or arbitrary non-audiometric frequencies.
 */
export const AUDG_REFERENCE_FREQUENCIES_HZ = [
  125, 160, 200, 250, 315, 400, 500, 630, 750, 800, 1000, 1250, 1500, 1600, 2000, 2500, 3000, 3150,
  4000, 5000, 6000, 6300, 8000, 9000, 10000, 11200, 12500, 14000, 16000,
] as const

const ALLOWED_FREQUENCY_SET = new Set<number>(AUDG_REFERENCE_FREQUENCIES_HZ)

const finiteNumberSchema = z.number().refine(Number.isFinite, {
  message: 'Expected a finite number',
})

export const audgReferenceFrequencySchema = z
  .number()
  .int()
  .refine((hz) => ALLOWED_FREQUENCY_SET.has(hz), {
    message: 'Frequency is not a supported audiometric reference frequency',
  })

const frequencyOnlyRowSchema = z
  .object({
    frequencyHz: audgReferenceFrequencySchema,
    /**
     * Signed offset (dB) added to raw dB SPL to yield dB HL:
     * `hearingLevelDbConverted = levelDb + offsetDb`.
     */
    offsetDb: finiteNumberSchema,
  })
  .strict()

const modelKeyedRowSchema = z
  .object({
    frequencyHz: audgReferenceFrequencySchema,
    earphoneModel: audgBoundedTokenSchema,
    /**
     * Signed offset (dB) added to raw dB SPL to yield dB HL:
     * `hearingLevelDbConverted = levelDb + offsetDb`.
     */
    offsetDb: finiteNumberSchema,
  })
  .strict()

const ansiTransducerSchema = z.enum(['headphone', 'insert'])
const isoTransducerSchema = z.literal('sound_field')

function checkUniqueFrequencyRows(
  rows: ReadonlyArray<{ frequencyHz: number }>,
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<number>()
  for (const [idx, row] of rows.entries()) {
    if (seen.has(row.frequencyHz)) {
      ctx.addIssue({
        code: 'custom',
        path: ['rows', idx, 'frequencyHz'],
        message: 'Duplicate frequencyHz in section',
      })
    }
    seen.add(row.frequencyHz)
  }
}

function checkUniqueModelFrequencyRows(
  rows: ReadonlyArray<{ frequencyHz: number; earphoneModel: string }>,
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>()
  for (const [idx, row] of rows.entries()) {
    const key = `${row.earphoneModel}:${row.frequencyHz}`
    if (seen.has(key)) {
      ctx.addIssue({
        code: 'custom',
        path: ['rows', idx, 'frequencyHz'],
        message: 'Duplicate earphoneModel and frequencyHz in section',
      })
    }
    seen.add(key)
  }
}

const ansiFrequencySectionSchema = z
  .object({
    edition: z.literal('ansi_s3_6_2025'),
    transducer: ansiTransducerSchema,
    keyedBy: z.literal('frequency'),
    rows: z.array(frequencyOnlyRowSchema).min(1),
  })
  .strict()
  .superRefine((section, ctx) => checkUniqueFrequencyRows(section.rows, ctx))

const ansiModelSectionSchema = z
  .object({
    edition: z.literal('ansi_s3_6_2025'),
    transducer: ansiTransducerSchema,
    keyedBy: z.literal('frequency_and_earphone_model'),
    rows: z.array(modelKeyedRowSchema).min(1),
  })
  .strict()
  .superRefine((section, ctx) => checkUniqueModelFrequencyRows(section.rows, ctx))

const isoFrequencySectionSchema = z
  .object({
    edition: z.literal('iso_389_7_2019'),
    transducer: isoTransducerSchema,
    keyedBy: z.literal('frequency'),
    rows: z.array(frequencyOnlyRowSchema).min(1),
  })
  .strict()
  .superRefine((section, ctx) => checkUniqueFrequencyRows(section.rows, ctx))

const isoModelSectionSchema = z
  .object({
    edition: z.literal('iso_389_7_2019'),
    transducer: isoTransducerSchema,
    keyedBy: z.literal('frequency_and_earphone_model'),
    rows: z.array(modelKeyedRowSchema).min(1),
  })
  .strict()
  .superRefine((section, ctx) => checkUniqueModelFrequencyRows(section.rows, ctx))

export const audgReferenceSectionSchema = z.union([
  ansiFrequencySectionSchema,
  ansiModelSectionSchema,
  isoFrequencySectionSchema,
  isoModelSectionSchema,
])

export type AudgReferenceSection = z.infer<typeof audgReferenceSectionSchema>

/**
 * Strict schema for an audiogram SPL-to-HL reference table.
 * Every `offsetDb` entry is the signed amount added to raw dB SPL to produce dB HL:
 * `hearingLevelDbConverted = levelDb + offsetDb`.
 */
export const audgReferenceTableSchema = z
  .object({
    tableId: audgBoundedTokenSchema,
    tableVersion: audgBoundedTokenSchema,
    sections: z.array(audgReferenceSectionSchema).min(1),
  })
  .strict()
  .superRefine((table, ctx) => {
    const seenSections = new Set<string>()
    for (const [idx, section] of table.sections.entries()) {
      audgConversionEditionSchema.parse(section.edition)
      const key = `${section.edition}:${section.transducer}`
      if (seenSections.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['sections', idx],
          message: 'Duplicate edition and transducer section',
        })
      }
      seenSections.add(key)
    }
  })

export type AudgReferenceTable = z.infer<typeof audgReferenceTableSchema>

export type AudgReferenceTableSummary = {
  edition: string
  tableId: string
  tableVersion: string
}

/**
 * Pinned SHA-256 hex digest of the production reference table file.
 * Remains `null` on QVR-75 so production conversion stays off until a written
 * software-use grant exists and Mark merges the table pull request.
 */
export const AUDG_REFERENCE_TABLE_SHA256: string | null = null

export type AudgReferenceTableLoadFailure =
  | 'hash_unpinned'
  | 'invalid_hash_pin'
  | 'missing_path'
  | 'missing_file'
  | 'hash_mismatch'
  | 'invalid_json'
  | 'schema_invalid'

const SHA256_HEX_PATTERN = /^[a-f0-9]{64}$/

function sha256Matches(rawBytes: Buffer, expectedHex: string): boolean {
  const actualHex = createHash('sha256').update(rawBytes).digest('hex')
  const actualBuf = Buffer.from(actualHex, 'utf8')
  const expectedBuf = Buffer.from(expectedHex, 'utf8')
  if (actualBuf.length !== expectedBuf.length) return false
  return timingSafeEqual(actualBuf, expectedBuf)
}

export function loadAudgReferenceTable(options?: {
  filePath?: string | null
  expectedSha256?: string | null
  onFailure?: (category: AudgReferenceTableLoadFailure) => void
}): AudgReferenceTable | null {
  const filePath = options?.filePath !== undefined ? options.filePath : getAudgReferenceTablePath()
  const expectedSha256 =
    options?.expectedSha256 !== undefined ? options.expectedSha256 : AUDG_REFERENCE_TABLE_SHA256
  const report = (category: AudgReferenceTableLoadFailure): null => {
    options?.onFailure?.(category)
    console.warn(`CDR AUDG reference table disabled category=${category}`)
    return null
  }

  if (expectedSha256 == null) {
    if (filePath != null && filePath.trim().length > 0) {
      return report('hash_unpinned')
    }
    return null
  }

  const normalizedPin = expectedSha256.trim().toLowerCase()
  if (!SHA256_HEX_PATTERN.test(normalizedPin)) {
    return report('invalid_hash_pin')
  }

  if (filePath == null || filePath.trim().length === 0) {
    return report('missing_path')
  }

  let rawBytes: Buffer
  try {
    rawBytes = readFileSync(filePath.trim())
  } catch {
    return report('missing_file')
  }

  if (!sha256Matches(rawBytes, normalizedPin)) {
    return report('hash_mismatch')
  }

  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(rawBytes.toString('utf8'))
  } catch {
    return report('invalid_json')
  }

  const checked = audgReferenceTableSchema.safeParse(parsedJson)
  if (!checked.success) {
    return report('schema_invalid')
  }

  return checked.data
}

export function summarizeAudgReferenceTable(
  table: AudgReferenceTable | null,
): AudgReferenceTableSummary | null {
  if (table == null) return null
  const editions: AudgConversionEdition[] = []
  for (const section of table.sections) {
    if (!editions.includes(section.edition)) {
      editions.push(section.edition)
    }
  }
  editions.sort()
  return {
    edition: editions.join('+'),
    tableId: table.tableId,
    tableVersion: table.tableVersion,
  }
}

export function editionForTransducer(transducer: AudgTransducer): AudgConversionEdition | null {
  switch (transducer) {
    case 'headphone':
    case 'insert':
      return 'ansi_s3_6_2025'
    case 'sound_field':
      return 'iso_389_7_2019'
    case 'bone':
      return null
    default: {
      const _exhaustive: never = transducer
      void _exhaustive
      return null
    }
  }
}

let bootLoadedTable: AudgReferenceTable | null | undefined
let testOverrideTable: AudgReferenceTable | null | undefined

export function getActiveAudgReferenceTable(): AudgReferenceTable | null {
  if (testOverrideTable !== undefined) return testOverrideTable
  if (bootLoadedTable === undefined) {
    bootLoadedTable = loadAudgReferenceTable()
  }
  return bootLoadedTable
}

export function setActiveAudgReferenceTableForTests(
  table: AudgReferenceTable | null | undefined,
): void {
  testOverrideTable = table
  if (table === undefined) {
    bootLoadedTable = undefined
  }
}
