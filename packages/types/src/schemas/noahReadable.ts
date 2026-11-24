import { z } from 'zod'
import {
  NOAH_PATIENT_GENDER_LABELS,
  NOAH_PATIENT_RECORD_EXCLUDED_FIELDS,
  NOAH_PATIENT_RECORD_FREE_TEXT_MAX_CHARS,
  NOAH_READABLE_FAMILY_IDS,
  NOAH_READABLE_NOT_DISPLAYED_REASONS,
  NOAH_READABLE_CELL_MAX_CHARS,
  NOAH_READABLE_SURFACES,
  NOAH_READABLE_TABLE_MAX_ROWS,
} from '../api/noahReadable.js'
import type { NoahRecordTreeUnit } from '../api/noahClinicalReview.js'
import { NOAH_ES_PATIENT_FIELDS } from '../noahEsGrantCatalog.js'

const excluded: ReadonlySet<string> = new Set(NOAH_PATIENT_RECORD_EXCLUDED_FIELDS)

const noahPatientRecordValueSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('text'),
      text: z.string().max(NOAH_PATIENT_RECORD_FREE_TEXT_MAX_CHARS),
      shortened: z.literal(true).optional(),
    })
    .strict(),
  z.object({ kind: z.literal('date'), date: z.string() }).strict(),
  z.object({ kind: z.literal('datetime'), at: z.string() }).strict(),
  z.object({ kind: z.literal('boolean'), value: z.boolean() }).strict(),
  z.object({ kind: z.literal('enum'), text: z.enum(NOAH_PATIENT_GENDER_LABELS) }).strict(),
  z.object({ kind: z.literal('not_recorded') }).strict(),
  z
    .object({
      kind: z.literal('not_displayed'),
      reason: z.enum(['unsupported_shape', 'too_long', 'chart_not_kept', 'not_received']),
    })
    .strict(),
])

/** Identity fields and the creator account id have no slot, whatever the server sends. */
export const noahPatientRecordFieldSchema = z
  .object({
    field: z
      .enum(NOAH_ES_PATIENT_FIELDS)
      .refine((field) => !excluded.has(field), { message: 'Field is not on the patient record' }),
    label: z.string(),
    value: noahPatientRecordValueSchema,
  })
  .strict()

const readableUnitSchema: z.ZodType<NoahRecordTreeUnit> = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('recorded'), text: z.string() }).strict(),
  z.object({ kind: z.literal('missing') }).strict(),
  z.object({ kind: z.literal('unrecognized'), text: z.string() }).strict(),
])

const noahReadableCellSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('text'),
      text: z.string().max(NOAH_READABLE_CELL_MAX_CHARS),
      shortened: z.literal(true).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('level'),
      text: z.string().max(NOAH_READABLE_CELL_MAX_CHARS),
      unit: readableUnitSchema,
    })
    .strict(),
  z.object({ kind: z.literal('empty') }).strict(),
])

const noahReadableSectionSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('fields'),
      title: z.string(),
      rows: z.array(z.object({ label: z.string(), cell: noahReadableCellSchema }).strict()),
    })
    .strict(),
  z
    .object({
      kind: z.literal('table'),
      title: z.string(),
      columns: z.array(z.object({ id: z.string(), label: z.string() }).strict()),
      rows: z.array(z.array(noahReadableCellSchema)).max(NOAH_READABLE_TABLE_MAX_ROWS),
      truncated: z
        .object({ shown: z.number().int().nonnegative(), total: z.number().int().nonnegative() })
        .strict()
        .optional(),
    })
    .strict(),
  z.object({ kind: z.literal('pointer'), surface: z.enum(NOAH_READABLE_SURFACES) }).strict(),
  z.object({ kind: z.literal('notice'), notice: z.literal('encrypted_part') }).strict(),
])

export const noahActionReadableResponseSchema = z
  .object({
    captureSlug: z.string(),
    outcome: z.discriminatedUnion('kind', [
      z
        .object({
          kind: z.literal('view'),
          family: z.enum([...NOAH_READABLE_FAMILY_IDS, 'existing_surface']),
          title: z.string(),
          sections: z.array(noahReadableSectionSchema),
          notShown: z
            .object({
              unregistered: z.number().int().nonnegative(),
              unparsed: z.number().int().nonnegative(),
            })
            .strict(),
        })
        .strict(),
      z
        .object({
          kind: z.literal('not_displayed'),
          reason: z.enum(NOAH_READABLE_NOT_DISPLAYED_REASONS),
        })
        .strict(),
    ]),
  })
  .strict()
