import { z } from 'zod'
import { audiogramSeverityLabelSchema } from '../audiogram/severityBands.js'

/**
 * Arrow Care unaided results & HearNumber slot DTO and strict P02 wall view model (QVR-224).
 *
 * - `unaidedResultsScoreSchema` is a discriminated union so the wall label and value always
 *   travel together and a HearNumber label can never sit on an ASI number (AC2).
 * - `p02WallViewModelSchema` enforces the exact 5-key allowlist and nested `.strict()` rules
 *   so no provider metadata, target, hold/removal fields, or day-of-month can reach the wall
 *   (BH224P-1, BH224P-2, BH224P-3).
 */

export const unaidedResultsScoreSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('asi'),
      value: z.number().min(0).max(100),
      scaleMax: z.literal(100),
      wallLabel: z.literal('Your Speech Access Score'),
    })
    .strict(),
  z
    .object({
      kind: z.literal('hear_number'),
      value: z.number(),
      scaleMax: z.number().positive(),
      wallLabel: z.literal('Your HearNumber'),
      formulaVersion: z.string().min(1),
    })
    .strict(),
])

export type UnaidedResultsScore = z.infer<typeof unaidedResultsScoreSchema>

export const unaidedResultsEarImpactSchema = z
  .object({
    ear: z.enum(['left', 'right']),
    severityLabel: audiogramSeverityLabelSchema.nullable(),
  })
  .strict()

export type UnaidedResultsEarImpact = z.infer<typeof unaidedResultsEarImpactSchema>

export const unaidedResultsEarClinicalSchema = z
  .object({
    pta4DbHl: z.number().nullable(),
    severityLabel: audiogramSeverityLabelSchema.nullable(),
    asiPercent: z.number().nullable(),
    strictSiiPercent: z.number().nullable(),
    coverage: z.number().min(0).max(1),
  })
  .strict()

export type UnaidedResultsEarClinical = z.infer<typeof unaidedResultsEarClinicalSchema>

export const unaidedResultsAsiIssueSchema = z
  .object({
    code: z.string().min(1),
    severity: z.enum(['error', 'warning', 'info']),
    message: z.string(),
  })
  .strict()

export type UnaidedResultsAsiIssue = z.infer<typeof unaidedResultsAsiIssueSchema>

export const unaidedResultsProviderMetaSchema = z
  .object({
    measureSlug: z.string().nullable(),
    noahSource: z.enum(['noah_es_api', 'noah_kb_export', 'suno_api']).nullable(),
    perEarClinical: z
      .object({
        left: unaidedResultsEarClinicalSchema,
        right: unaidedResultsEarClinicalSchema,
      })
      .strict(),
    binauralAsiPercent: z.number().nullable(),
    binauralStrictSiiPercent: z.number().nullable(),
    binauralCoverage: z.number().min(0).max(1),
    asymmetryFlag: z.boolean().nullable(),
    withheldSplCount: z.number().int().min(0),
    withheldUnknownUnitCount: z.number().int().min(0),
    withheldSplNote: z.string().nullable(),
    intakeChiefConcern: z.string().nullable(),
    asiIssues: z.array(unaidedResultsAsiIssueSchema),
  })
  .strict()

export type UnaidedResultsProviderMeta = z.infer<typeof unaidedResultsProviderMetaSchema>

export const unaidedResultsCounselingDtoSchema = z
  .object({
    measuredOnVisitDate: z.boolean(),
    measuredDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    audiogramAvailable: z.boolean(),
    splWithheld: z.boolean(),
    score: unaidedResultsScoreSchema.nullable(),
    perEarImpact: z.array(unaidedResultsEarImpactSchema).max(2),
    providerMeta: unaidedResultsProviderMetaSchema,
  })
  .strict()

export type UnaidedResultsCounselingDto = z.infer<typeof unaidedResultsCounselingDtoSchema>

export const p02ScreenDataSchema = z
  .object({
    results: unaidedResultsCounselingDtoSchema,
    presentEarlierAudiogram: z.boolean(),
  })
  .strict()

export type P02ScreenData = z.infer<typeof p02ScreenDataSchema>

/** Month and year only — never a day of month (BH224P-2). */
export const P02_OLDER_RESULT_BANNER_RE = /^Results from [A-Z][a-z]+ \d{4}$/

export const P02_WALL_FOOTER = 'Next steps with your provider' as const

export const p02WallViewModelSchema = z
  .object({
    readiness: z.enum(['ready', 'not_ready']),
    score: unaidedResultsScoreSchema.nullable(),
    perEarImpact: z.array(unaidedResultsEarImpactSchema).max(2),
    olderResultBanner: z.string().regex(P02_OLDER_RESULT_BANNER_RE).nullable(),
    footer: z.literal(P02_WALL_FOOTER),
  })
  .strict()

export type P02WallViewModel = z.infer<typeof p02WallViewModelSchema>
