import { z } from 'zod'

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
export const cdrPatientDetailResponseSchema = z
  .object({
    patient: z.object({ slug: z.string() }).passthrough(),
    policies: z.array(z.unknown()),
    measures: z.array(z.unknown()),
    rawPayloadAccess: z.enum(['granted', 'denied']),
  })
  .passthrough()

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

export const cdrPaymentDetailResponseSchema = z
  .object({
    slug: z.string(),
    patient: cdrPatientSummaryRefSchema,
    rawPayloadAccess: z.enum(['granted', 'denied']),
  })
  .passthrough()
