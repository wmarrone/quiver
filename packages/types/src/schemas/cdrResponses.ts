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

export const cdrPatientListResponseSchema = z.object({
  items: z.array(cdrPatientListItemSchema),
  nextCursor: z.string().nullable(),
})

/** Patient detail is large; validate envelope fields and keep nested arrays opaque. */
export const cdrPatientDetailResponseSchema = z
  .object({
    patient: z.object({ slug: z.string() }).passthrough(),
    policies: z.array(z.unknown()),
    visits: z.array(z.unknown()),
    measures: z.array(z.unknown()),
    devices: z.array(z.unknown()),
    invoices: z.array(z.unknown()),
    payments: z.array(z.unknown()),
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

export const cdrInvoiceListResponseSchema = z.object({
  items: z.array(cdrInvoiceListItemSchema),
  nextCursor: z.string().nullable(),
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

export const cdrPaymentListResponseSchema = z.object({
  items: z.array(cdrPaymentListItemSchema),
  nextCursor: z.string().nullable(),
})

export const cdrPaymentDetailResponseSchema = z
  .object({
    slug: z.string(),
    patient: cdrPatientSummaryRefSchema,
    rawPayloadAccess: z.enum(['granted', 'denied']),
  })
  .passthrough()
