import { z } from 'zod'
import { isLicenseStatusKey, type LicenseStatusKey } from '../licenseStatuses.js'
import { isStaffLicenseTypeKey, type StaffLicenseTypeKey } from '../staffLicenseTypes.js'
import { isUsStateCode, type UsStateCode } from '../usStates.js'
import { isoDateField, slugField, trimmedTextFieldNullable } from './_fields.js'

const STATE_INVALID_MESSAGE = 'State is not valid'
const LICENSE_TYPE_INVALID_MESSAGE = 'License type is not valid'
const LICENSE_STATUS_INVALID_MESSAGE = 'License status is not valid'
const LICENSE_NUMBER_REQUIRED_MESSAGE = 'License number is required'
const LICENSE_NUMBER_TOO_LONG_MESSAGE = 'License number is too long'
const WINDOW_INVALID_MESSAGE = 'Window is not valid'
const INCLUDE_DEACTIVATED_INVALID_MESSAGE = 'includeDeactivated is not valid'
const EXPIRES_BEFORE_ISSUED_MESSAGE = 'Expiration date must be on or after issued date'

function isValidCalendarDate(iso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) return false
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  const dt = new Date(Date.UTC(year, month - 1, day))
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day
}

const strictIsoDateField = isoDateField.refine(isValidCalendarDate, {
  message: 'date must be YYYY-MM-DD',
})

const optionalNullableDate = z.union([strictIsoDateField, z.null()]).optional()

const staffLicenseStateField = z
  .string({ error: STATE_INVALID_MESSAGE })
  .transform((raw, ctx): UsStateCode => {
    const normalized = raw.trim().toUpperCase()
    if (!isUsStateCode(normalized)) {
      ctx.addIssue({ code: 'custom', message: STATE_INVALID_MESSAGE })
      return z.NEVER
    }
    return normalized
  })

const staffLicenseTypeField = z
  .string({ error: LICENSE_TYPE_INVALID_MESSAGE })
  .refine(isStaffLicenseTypeKey, { message: LICENSE_TYPE_INVALID_MESSAGE }) as z.ZodType<
  StaffLicenseTypeKey,
  string
>

const staffLicenseStatusField = z
  .string({ error: LICENSE_STATUS_INVALID_MESSAGE })
  .refine(isLicenseStatusKey, { message: LICENSE_STATUS_INVALID_MESSAGE }) as z.ZodType<
  LicenseStatusKey,
  string
>

const staffLicenseNumberField = z
  .string({ error: LICENSE_NUMBER_REQUIRED_MESSAGE })
  .transform((raw, ctx) => {
    const trimmed = raw.trim()
    if (trimmed.length === 0) {
      ctx.addIssue({ code: 'custom', message: LICENSE_NUMBER_REQUIRED_MESSAGE })
      return z.NEVER
    }
    if (trimmed.length > 100) {
      ctx.addIssue({ code: 'custom', message: LICENSE_NUMBER_TOO_LONG_MESSAGE })
      return z.NEVER
    }
    return trimmed
  })

const optionalNullableIssuingAuthority = trimmedTextFieldNullable(255)
const optionalNullableNotes = z.union([z.string().max(10000), z.null()]).optional()

function checkIssuedBeforeExpires(
  v: { issuedOn?: string | null; expiresOn?: string | null },
  ctx: z.RefinementCtx,
): void {
  if (v.issuedOn != null && v.expiresOn != null && v.issuedOn > v.expiresOn) {
    ctx.addIssue({
      code: 'custom',
      message: EXPIRES_BEFORE_ISSUED_MESSAGE,
      path: ['expiresOn'],
    })
  }
}

/** POST /api/staff/:userSlug/licenses — strict; never echoes invalid values. */
export const createStaffLicenseRequestSchema = z
  .object({
    state: staffLicenseStateField,
    licenseType: staffLicenseTypeField,
    licenseNumber: staffLicenseNumberField,
    issuingAuthority: optionalNullableIssuingAuthority.default(null),
    issuedOn: optionalNullableDate.default(null),
    expiresOn: optionalNullableDate.default(null),
    renewsOn: optionalNullableDate.default(null),
    status: staffLicenseStatusField.optional().default('active'),
    notes: optionalNullableNotes.default(null),
  })
  .strict()
  .superRefine((v, ctx) => {
    checkIssuedBeforeExpires(v, ctx)
  })

/** PATCH /api/staff/:userSlug/licenses/:licenseSlug — at least one field; strict. */
export const patchStaffLicenseRequestSchema = z
  .object({
    state: staffLicenseStateField.optional(),
    licenseType: staffLicenseTypeField.optional(),
    licenseNumber: staffLicenseNumberField.optional(),
    issuingAuthority: optionalNullableIssuingAuthority,
    issuedOn: optionalNullableDate,
    expiresOn: optionalNullableDate,
    renewsOn: optionalNullableDate,
    status: staffLicenseStatusField.optional(),
    notes: optionalNullableNotes,
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })
  .superRefine((v, ctx) => {
    checkIssuedBeforeExpires(v, ctx)
  })

export type StaffLicenseRenewalsWindowKey = '30' | '60' | '90' | 'all'

const renewalsWindowField = z
  .string({ error: WINDOW_INVALID_MESSAGE })
  .refine(
    (v): v is StaffLicenseRenewalsWindowKey =>
      v === '30' || v === '60' || v === '90' || v === 'all',
    { message: WINDOW_INVALID_MESSAGE },
  )

/** GET /api/staff/licenses query schema — strict, fixed messages. */
export const staffLicenseRenewalsQuerySchema = z
  .object({
    practiceSlug: slugField.optional(),
    locationSlug: slugField.optional(),
    state: staffLicenseStateField.optional(),
    windowDays: renewalsWindowField.optional(),
    q: z.string().trim().max(100, 'Search query is too long').optional(),
  })
  .strict()

/** GET /api/staff query schema — strict. */
export const staffListQuerySchema = z
  .object({
    practiceSlug: slugField.optional(),
    locationSlug: slugField.optional(),
    q: z.string().trim().max(100, 'Search query is too long').optional(),
  })
  .strict()

/** GET /api/staff/:userSlug and GET /api/staff/:userSlug/licenses query schema — strict. */
export const staffIncludeDeactivatedQuerySchema = z
  .object({
    includeDeactivated: z
      .string({ error: INCLUDE_DEACTIVATED_INVALID_MESSAGE })
      .refine((v) => v === 'true' || v === 'false', {
        message: INCLUDE_DEACTIVATED_INVALID_MESSAGE,
      })
      .optional(),
  })
  .strict()

/** React Hook Form schema for Add / Edit Staff License dialog. */
export const staffLicenseFormSchema = z
  .object({
    state: z.string().refine((v) => isUsStateCode(v.trim().toUpperCase()), {
      message: STATE_INVALID_MESSAGE,
    }),
    licenseType: z.string().refine(isStaffLicenseTypeKey, {
      message: LICENSE_TYPE_INVALID_MESSAGE,
    }),
    licenseNumber: z
      .string()
      .refine((v) => v.trim().length > 0, { message: LICENSE_NUMBER_REQUIRED_MESSAGE })
      .refine((v) => v.trim().length <= 100, { message: LICENSE_NUMBER_TOO_LONG_MESSAGE }),
    issuingAuthority: z.string().max(255, 'Issuing authority is too long').optional(),
    issuedOn: z.string().optional(),
    expiresOn: z.string().optional(),
    renewsOn: z.string().optional(),
    status: z.string().refine(isLicenseStatusKey, { message: LICENSE_STATUS_INVALID_MESSAGE }),
    notes: z.string().max(10000, 'Notes are too long').optional(),
  })
  .superRefine((v, ctx) => {
    const issued = v.issuedOn?.trim() || null
    const expires = v.expiresOn?.trim() || null
    const renews = v.renewsOn?.trim() || null
    if (issued != null && !isValidCalendarDate(issued)) {
      ctx.addIssue({ code: 'custom', message: 'date must be YYYY-MM-DD', path: ['issuedOn'] })
    }
    if (expires != null && !isValidCalendarDate(expires)) {
      ctx.addIssue({ code: 'custom', message: 'date must be YYYY-MM-DD', path: ['expiresOn'] })
    }
    if (renews != null && !isValidCalendarDate(renews)) {
      ctx.addIssue({ code: 'custom', message: 'date must be YYYY-MM-DD', path: ['renewsOn'] })
    }
    if (
      issued != null &&
      expires != null &&
      isValidCalendarDate(issued) &&
      isValidCalendarDate(expires) &&
      issued > expires
    ) {
      ctx.addIssue({
        code: 'custom',
        message: EXPIRES_BEFORE_ISSUED_MESSAGE,
        path: ['expiresOn'],
      })
    }
  })

export type StaffLicenseFormInput = z.input<typeof staffLicenseFormSchema>
export type StaffLicenseFormValues = z.output<typeof staffLicenseFormSchema>
