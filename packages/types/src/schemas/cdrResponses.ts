import { z } from 'zod'
import { NOAH_PARSE_REJECTION_REASONS } from '../noahParseRejection.js'
import { noahPatientRecordFieldSchema } from './noahReadable.js'

const nullableString = z.string().nullable()

export const cdrPatientListItemSchema = z.object({
  slug: z.string(),
  givenName: nullableString,
  familyName: nullableString,
  displayFullName: nullableString,
  dateOfBirth: nullableString,
  ehrId: nullableString,
  ehrUpdatedAt: nullableString,
  deactivatedAt: nullableString,
})

export const offsetPageMetaSchema = z.object({
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative(),
})

export const cdrPatientListResponseSchema = offsetPageMetaSchema.extend({
  items: z.array(cdrPatientListItemSchema),
})

/** Patient detail is large; validate envelope fields and keep nested arrays opaque. */
const cdrPatientLiveDetailSchema = z
  .object({
    kind: z.literal('patient'),
    noahPatientNotice: z.enum(['deleted_in_noah']).nullable(),
    patient: z.object({ slug: z.string() }).passthrough(),
    policies: z.array(z.unknown()),
    measures: z.array(z.unknown()),
    rawPayloadAccess: z.enum(['granted', 'denied']),
    patientIntakeViewEnabled: z.boolean().optional(),
  })
  .passthrough()

const cdrPatientMergedDetailSchema = z.object({
  kind: z.literal('merged'),
  mergedIntoPatientSlug: z.string().min(1),
})

export const cdrPatientDetailResponseSchema = z.preprocess(
  (value) => {
    if (value == null || typeof value !== 'object' || Array.isArray(value)) return value
    const record = value as Record<string, unknown>
    if (record.kind == null) {
      return { ...record, kind: 'patient', noahPatientNotice: null }
    }
    return value
  },
  z.discriminatedUnion('kind', [cdrPatientLiveDetailSchema, cdrPatientMergedDetailSchema]),
)

export const cdrPatientSummaryRefSchema = z.object({
  slug: z.string(),
  displayFullName: nullableString,
  givenName: nullableString.optional(),
  familyName: nullableString.optional(),
  ehrId: nullableString,
})

export const cdrInvoiceListItemSchema = z
  .object({
    slug: z.string(),
    patient: cdrPatientSummaryRefSchema,
  })
  .passthrough()

export const cdrInvoiceListResponseSchema = offsetPageMetaSchema.extend({
  items: z.array(cdrInvoiceListItemSchema),
})

export const cdrLineItemListItemSchema = z
  .object({
    slug: z.string(),
    patient: z.object({ slug: z.string() }).passthrough(),
  })
  .passthrough()

export const cdrLineItemListResponseSchema = offsetPageMetaSchema.extend({
  items: z.array(cdrLineItemListItemSchema),
})

export const cdrPatientVisitListResponseSchema = offsetPageMetaSchema.extend({
  items: z.array(z.object({ slug: z.string() }).passthrough()),
})

export const cdrVisitListItemSchema = z
  .object({
    slug: z.string(),
    patient: z.object({ slug: z.string() }).passthrough(),
  })
  .passthrough()

export const cdrVisitListResponseSchema = offsetPageMetaSchema.extend({
  items: z.array(cdrVisitListItemSchema),
})

export const cdrPatientDeviceListResponseSchema = offsetPageMetaSchema.extend({
  items: z.array(z.object({ slug: z.string() }).passthrough()),
})

export const cdrInvoiceDetailResponseSchema = z
  .object({
    slug: z.string(),
    patient: cdrPatientSummaryRefSchema,
    rawPayloadAccess: z.enum(['granted', 'denied']),
  })
  .passthrough()

export const cdrPaymentListItemSchema = z
  .object({
    slug: z.string(),
    patient: cdrPatientSummaryRefSchema,
  })
  .passthrough()

export const cdrPaymentListResponseSchema = offsetPageMetaSchema.extend({
  items: z.array(cdrPaymentListItemSchema),
})

const noahRecordTreeCutoffSchema = z
  .object({
    reason: z.enum(['node_limit', 'byte_limit', 'depth_limit']),
    limit: z.number().int().positive(),
  })
  .strict()

const noahRecordTreeUnitSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('recorded'), text: z.string() }).strict(),
  z.object({ kind: z.literal('missing') }).strict(),
  z.object({ kind: z.literal('unrecognized'), text: z.string() }).strict(),
])

export const noahRecordTreeNodeSchema = z
  .object({
    recordedName: z.string().optional(),
    label: z.string(),
    unknown: z.boolean().optional(),
    unparsed: z.boolean().optional(),
    encrypted: z.boolean().optional(),
    value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
    unit: noahRecordTreeUnitSchema.optional(),
    expandable: z.boolean().optional(),
    cursor: z.string().optional(),
    cutoff: noahRecordTreeCutoffSchema.optional(),
  })
  .strict()
  .superRefine((node, ctx) => {
    if (node.encrypted === true && 'value' in node && node.value !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'Encrypted node cannot include a value',
        path: ['value'],
      })
    }
  })

export const noahActionTreeResponseSchema = z
  .object({
    captureSlug: z.string(),
    presentation: z.enum(['public', 'stub']),
    stubReason: z.enum(['unparsed']).optional(),
    parseRejections: z
      .array(
        z.object({
          status: z.literal('parse_rejected'),
          reason: z.enum(NOAH_PARSE_REJECTION_REASONS),
          byteSize: z.number().int().nonnegative(),
        }),
      )
      .optional(),
    nodes: z.array(noahRecordTreeNodeSchema),
    continuationCursor: z.string().optional(),
    cutoff: noahRecordTreeCutoffSchema.optional(),
  })
  .strict()

export const noahClinicalReviewActionSchema = z.object({
  captureSlug: z.string(),
  dataType: z.number().int().nullable(),
  label: z.string(),
  actionDate: z.string().nullable(),
  sessionId: z.string().nullable(),
  presentation: z.enum(['public', 'stub']),
  stubReason: z.enum(['unparsed']).optional(),
  shortened: z.boolean().optional(),
  omittedField: z.boolean().optional(),
  outline: z.array(noahRecordTreeNodeSchema).optional(),
  expandable: z.boolean().optional(),
  parseRejections: z
    .array(
      z.object({
        status: z.literal('parse_rejected'),
        reason: z.enum(NOAH_PARSE_REJECTION_REASONS),
        byteSize: z.number().int().nonnegative(),
      }),
    )
    .optional(),
  publicDocument: z.unknown().optional(),
})

export const noahClinicalReviewDetailResponseSchema = z.object({
  patient: z.object({
    slug: z.string(),
    givenName: nullableString,
    familyName: nullableString,
    middleName: nullableString,
    displayFullName: nullableString,
    dateOfBirth: nullableString,
    email: nullableString,
    phone: nullableString,
    addressLine1: nullableString,
    addressLine2: nullableString,
    city: nullableString,
    state: nullableString,
    country: nullableString,
    postalCode: nullableString,
    deactivatedAt: nullableString,
  }),
  record: z.array(noahPatientRecordFieldSchema),
  sessions: z.array(
    z.object({
      sessionId: z.string().nullable(),
      actions: z.array(noahClinicalReviewActionSchema),
    }),
  ),
})

export const cdrPaymentDetailResponseSchema = z
  .object({
    slug: z.string(),
    patient: cdrPatientSummaryRefSchema,
    rawPayloadAccess: z.enum(['granted', 'denied']),
  })
  .passthrough()
