import { z } from 'zod'
import {
  NOAH_PATIENT_GENDER_LABELS,
  NOAH_PATIENT_RECORD_EXCLUDED_FIELDS,
  NOAH_PATIENT_RECORD_FREE_TEXT_MAX_CHARS,
} from '../api/noahReadable.js'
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
